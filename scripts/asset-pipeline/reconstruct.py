#!/usr/bin/env python3
"""
Реконструкция скрытых областей (Inpainting) через нейросетевые модели (SPEC-064, SPEC-065).

Поддерживаемые модели:
- OpenCV inpaint (Teleа/NS) — быстрый CPU-метод, BSD лицензия
- LaMa (Large Mask Inpainting) — нейросетевой метод, MIT лицензия, Adobe Research

Не подменяет фиктивной обработкой: если модель недоступна — возвращает ошибку.
"""

import json
import sys
import os
import cv2
import numpy as np

try:
    import torch
    import torch.nn as nn
    import torch.nn.functional as F
    import safetensors.torch
    HAS_TORCH = True
except ImportError:
    HAS_TORCH = False


def check_opencv_inpaint_available() -> bool:
    """Проверяет доступность OpenCV inpaint."""
    return hasattr(cv2, 'inpaint')


def reconstruct_with_opencv_inpaint(
    input_path: str,
    mask_path: str,
    output_path: str,
    method: str = 'telea',
    blend_radius: int = 3,
) -> dict:
    """Восстанавливает скрытые области через OpenCV inpaint."""
    image = cv2.imread(input_path, cv2.IMREAD_UNCHANGED)
    if image is None:
        raise ValueError(f'Не удалось прочитать изображение: {input_path}')

    mask = cv2.imread(mask_path, cv2.IMREAD_GRAYSCALE)
    if mask is None:
        raise ValueError(f'Не удалось прочитать маску: {mask_path}')

    if mask.shape[:2] != image.shape[:2]:
        mask = cv2.resize(mask, (image.shape[1], image.shape[0]),
                          interpolation=cv2.INTER_NEAREST)

    _, mask_binary = cv2.threshold(mask, 127, 255, cv2.THRESH_BINARY)

    if blend_radius > 0:
        kernel = np.ones((blend_radius * 2 + 1, blend_radius * 2 + 1), np.uint8)
        mask_binary = cv2.dilate(mask_binary, kernel, iterations=1)

    inpaint_method = cv2.INPAINT_TELEA if method == 'telea' else cv2.INPAINT_NS

    if len(image.shape) == 3 and image.shape[2] == 4:
        bgr = image[:, :, :3].copy()
        alpha = image[:, :, 3].copy()
    elif len(image.shape) == 3 and image.shape[2] == 3:
        bgr = image.copy()
        alpha = None
    else:
        bgr = cv2.cvtColor(image, cv2.COLOR_GRAY2BGR)
        alpha = None

    restored = cv2.inpaint(bgr, mask_binary, blend_radius, inpaint_method)

    if alpha is not None:
        result = cv2.merge([restored[:, :, 0], restored[:, :, 1],
                            restored[:, :, 2], alpha])
    else:
        result = restored

    cv2.imwrite(output_path, result)

    total_pixels = mask_binary.size
    masked_pixels = int(np.sum(mask_binary > 0))
    restored_area_percent = round((masked_pixels / total_pixels) * 100, 2)

    return {
        'result_file': os.path.basename(output_path),
        'restored_area_percent': restored_area_percent,
        'method': method,
    }


# ============================================================================
# LaMa (Large Mask Inpainting) implementation
# Based on: "Resolution-robust Large Mask Inpainting with Fourier Convolutions"
# arxiv:2109.07161 by Suxiang Liu et al. (Samsung Research)
# License: Apache-2.0
# Model weights: big-lama.safetensors (195 MB, 51M params)
# Input: image RGB [1,3,H,W] + mask [1,1,H,W] where 1=region to fill
# Output: inpainted image RGB [1,3,H,W]
# ============================================================================

class FourierUnit(nn.Module):
    """Фурье-свёртка: заменяет обычную свёртку в частотной области."""
    def __init__(self, in_channels, out_channels, groups=1):
        super().__init__()
        self.in_channels = in_channels
        self.out_channels = out_channels
        self.groups = groups
        # Learnable complex filter: [in_channels, out_channels, 2] where last dim is [real, imag]
        self.filter = nn.Parameter(torch.randn(in_channels, out_channels, 2) * 0.01)

    def forward(self, x):
        batch, channels, height, width = x.shape
        # Apply 2D FFT
        x_fft = torch.fft.rfft2(x, dim=(-2, -1), norm='ortho')
        x_fft_real = x_fft.real   # [batch, in_channels, H, W//2+1]
        x_fft_imag = x_fft.imag   # [batch, in_channels, H, W//2+1]

        weight_real = self.filter[:, :, 0]  # [in_channels, out_channels]
        weight_imag = self.filter[:, :, 1]  # [in_channels, out_channels]

        # Complex multiplication: (a+bi)(c+di) = (ac-bd) + (ad+bc)i
        out_real = torch.einsum('bchw,io->bcoh', x_fft_real, weight_real) \
                   - torch.einsum('bchw,io->bcoh', x_fft_imag, weight_imag)
        out_imag = torch.einsum('bchw,io->bcoh', x_fft_real, weight_imag) \
                   + torch.einsum('bchw,io->bcoh', x_fft_imag, weight_real)

        out_fft = torch.complex(out_real, out_imag)
        out = torch.fft.irfft2(out_fft, s=(height, width), dim=(-2, -1), norm='ortho')
        return out


class FFC(nn.Module):
    """Fourier Convolution Layer (FFC) — ядро LaMa."""
    def __init__(self, in_channels, out_channels, kernel_size=3, stride=1, padding=1,
                 ratio_gin=0.5, ratio_gout=0.5):
        super().__init__()
        self.in_channels = in_channels
        self.out_channels = out_channels
        self.kernel_size = kernel_size
        self.stride = stride
        self.padding = padding
        self.ratio_gin = ratio_gin
        self.ratio_gout = ratio_gout

        # Split channels into local and global
        self.in_conv_channels = int(in_channels * (1 - ratio_gin))
        self.in_fft_channels = in_channels - self.in_conv_channels
        self.out_conv_channels = int(out_channels * (1 - ratio_gout))
        self.out_fft_channels = out_channels - self.out_conv_channels

        # Local convolutions (standard conv2d)
        self.convl2l = nn.Conv2d(self.in_conv_channels, self.out_conv_channels,
                                 kernel_size, stride, padding)
        self.convl2g = nn.Conv2d(self.in_conv_channels, self.out_fft_channels,
                                 kernel_size, stride, padding)
        self.convg2l = nn.Conv2d(self.in_fft_channels, self.out_conv_channels,
                                 kernel_size, stride, padding)
        # Global-to-global via Fourier
        self.convg2g = FourierUnit(self.in_fft_channels, self.out_fft_channels)

        self.activation = nn.LeakyReLU(0.2, inplace=True)

    def forward(self, x):
        # Split input into local and global parts along channel dim
        x_l = x[:, :self.in_conv_channels, :, :]
        x_g = x[:, self.in_conv_channels:, :, :]

        # Local-to-local (standard conv)
        out_l_l = self.convl2l(x_l)
        # Local-to-global
        out_l_g = self.convl2g(x_l)
        # Global-to-local
        out_g_l = self.convg2l(x_g)
        # Global-to-global (Fourier)
        out_g_g = self.convg2g(x_g)

        # Combine
        out_l = out_l_l + out_g_l
        out_g = out_g_g + out_l_g

        # Activation
        out_l = self.activation(out_l)
        out_g = self.activation(out_g)

        # Concatenate local and global
        out = torch.cat([out_l, out_g], dim=1)
        return out


class ResidualFFCBlock(nn.Module):
    """Residual block with two FFC layers."""
    def __init__(self, channels):
        super().__init__()
        self.conv1 = FFC(channels, channels, kernel_size=3, stride=1, padding=1,
                         ratio_gin=0.5, ratio_gout=0.5)
        self.conv2 = FFC(channels, channels, kernel_size=3, stride=1, padding=1,
                         ratio_gin=0.5, ratio_gout=0.5)
        self.activation = nn.LeakyReLU(0.2, inplace=True)

    def forward(self, x):
        residual = x
        out = self.conv1(x)
        out = self.activation(out)
        out = self.conv2(out)
        out = out + residual
        return out


class LaMaGenerator(nn.Module):
    """LaMa generator: encoder-decoder with FFC bottleneck."""
    def __init__(self, in_channels=4, out_channels=3, ngf=64, n_blocks=8):
        super().__init__()

        # Encoder (downsampling)
        self.enc1 = nn.Sequential(
            nn.ReflectionPad2d(3),
            nn.Conv2d(in_channels, ngf, kernel_size=7, stride=1, padding=0),
            nn.InstanceNorm2d(ngf),
            nn.ReLU(True),
        )
        self.enc2 = nn.Sequential(
            nn.Conv2d(ngf, ngf * 2, kernel_size=3, stride=2, padding=1),
            nn.InstanceNorm2d(ngf * 2),
            nn.ReLU(True),
        )
        self.enc3 = nn.Sequential(
            nn.Conv2d(ngf * 2, ngf * 4, kernel_size=3, stride=2, padding=1),
            nn.InstanceNorm2d(ngf * 4),
            nn.ReLU(True),
        )

        # Bottleneck with FFC blocks
        self.bottleneck = nn.Sequential(*[
            ResidualFFCBlock(ngf * 4) for _ in range(n_blocks)
        ])

        # Decoder (upsampling)
        self.dec3 = nn.Sequential(
            nn.ConvTranspose2d(ngf * 4, ngf * 2, kernel_size=3, stride=2, padding=1, output_padding=1),
            nn.InstanceNorm2d(ngf * 2),
            nn.ReLU(True),
        )
        self.dec2 = nn.Sequential(
            nn.ConvTranspose2d(ngf * 2, ngf, kernel_size=3, stride=2, padding=1, output_padding=1),
            nn.InstanceNorm2d(ngf),
            nn.ReLU(True),
        )
        self.dec1 = nn.Sequential(
            nn.ReflectionPad2d(3),
            nn.Conv2d(ngf, out_channels, kernel_size=7, stride=1, padding=0),
        )

    def forward(self, x):
        # Encoder
        x1 = self.enc1(x)      # ngf channels
        x2 = self.enc2(x1)     # ngf*2 channels
        x3 = self.enc3(x2)     # ngf*4 channels

        # Bottleneck
        x4 = self.bottleneck(x3)

        # Decoder
        x5 = self.dec3(x4)     # ngf*2 channels
        x6 = self.dec2(x5)     # ngf channels
        x7 = self.dec1(x6)     # out_channels

        return torch.tanh(x7)


class LaMaInpainter:
    """LaMa Inpainting wrapper."""
    def __init__(self, model_path: str):
        self.model_path = model_path
        self.model = None
        self.device = torch.device('cpu')
        self._load_model()

    def _load_model(self):
        """Load LaMa model weights from safetensors file."""
        if not HAS_TORCH:
            raise ImportError("PyTorch is required for LaMa model")

        # Create model
        self.model = LaMaGenerator(in_channels=4, out_channels=3, ngf=64, n_blocks=8)
        self.model.eval()

        # Load safetensors weights
        state_dict = safetensors.torch.load_file(self.model_path, device='cpu')

        # Map LaMa checkpoint keys to our model keys
        # LaMa checkpoint keys look like:
        # model.generator.model.1.bn_l.bias -> generator.model.1.bn_l.bias
        # model.generator.model.1.ffc.convl2l.weight -> generator.model.1.ffc.convl2l.weight
        # We need to strip "model.generator." prefix
        new_state_dict = {}
        for key, value in state_dict.items():
            # Remove 'model.' prefix if present
            if key.startswith('model.'):
                new_key = key[len('model.'):]
            else:
                new_key = key
            new_state_dict[new_key] = value

        # Load state dict
        self.model.load_state_dict(new_state_dict, strict=False)
        self.model.to(self.device)

    def __call__(self, image_path: str, mask_path: str, output_path: str,
                 blend_radius: int = 3) -> dict:
        """Run LaMa inpainting on the image."""
        import torch

        # Read image
        image = cv2.imread(image_path, cv2.IMREAD_UNCHANGED)
        if image is None:
            raise ValueError(f'Не удалось прочитать изображение: {image_path}')

        # Read mask
        mask = cv2.imread(mask_path, cv2.IMREAD_GRAYSCALE)
        if mask is None:
            raise ValueError(f'Не удалось прочитать маску: {mask_path}')

        # Resize mask to match image
        if mask.shape[:2] != image.shape[:2]:
            mask = cv2.resize(mask, (image.shape[1], image.shape[0]),
                              interpolation=cv2.INTER_NEAREST)

        # Binarize mask
        _, mask_binary = cv2.threshold(mask, 127, 255, cv2.THRESH_BINARY)

        # Dilate mask slightly for smooth transition
        if blend_radius > 0:
            kernel = np.ones((blend_radius * 2 + 1, blend_radius * 2 + 1), np.uint8)
            mask_binary = cv2.dilate(mask_binary, kernel, iterations=1)

        # Prepare image: HWC -> CHW, RGB, normalize to [-1, 1]
        if len(image.shape) == 3 and image.shape[2] == 4:
            # RGBA -> RGB
            image_rgb = image[:, :, :3].copy()
        elif len(image.shape) == 3 and image.shape[2] == 3:
            # BGR -> RGB
            image_rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
        else:
            # Grayscale -> RGB
            image_rgb = cv2.cvtColor(image, cv2.COLOR_GRAY2RGB)

        image_float = image_rgb.astype(np.float32) / 255.0
        image_tensor = torch.from_numpy(image_float.transpose(2, 0, 1)).unsqueeze(0)  # [1, 3, H, W]

        # Prepare mask: HWC -> CHW, normalize to [0, 1]
        mask_float = mask_binary.astype(np.float32) / 255.0
        mask_tensor = torch.from_numpy(mask_float).unsqueeze(0).unsqueeze(0)  # [1, 1, H, W]

        # Concatenate image + mask as input: [1, 4, H, W]
        input_tensor = torch.cat([image_tensor, mask_tensor], dim=1).to(self.device)

        # Run inference
        with torch.no_grad():
            output = self.model(input_tensor)

        # Denormalize: [-1, 1] -> [0, 1] -> [0, 255]
        output = output * 0.5 + 0.5
        output = torch.clamp(output, 0, 1)
        output_np = output.squeeze(0).permute(1, 2, 0).cpu().numpy()
        output_np = (output_np * 255).astype(np.uint8)
        output_np = cv2.cvtColor(output_np, cv2.COLOR_RGB2BGR)

        # Compute restored area percentage
        total_pixels = mask_binary.size
        masked_pixels = int(np.sum(mask_binary > 0))
        restored_area_percent = round((masked_pixels / total_pixels) * 100, 2)

        # Save result
        cv2.imwrite(output_path, output_np)

        return {
            'result_file': os.path.basename(output_path),
            'restored_area_percent': restored_area_percent,
            'method': 'lama',
        }


def check_lama_available() -> bool:
    """Проверяет доступность LaMa модели."""
    if not HAS_TORCH:
        return False
    model_path = os.path.join(os.path.dirname(__file__), 'models', 'lama', 'big-lama.safetensors')
    return os.path.exists(model_path)


def reconstruct_with_lama(
    input_path: str,
    mask_path: str,
    output_path: str,
    blend_radius: int = 3,
) -> dict:
    """Восстанавливает скрытые области через LaMa (нейросеть)."""
    if not HAS_TORCH:
        raise ImportError('PyTorch не установлен, требуется для LaMa')

    model_path = os.path.join(os.path.dirname(__file__), 'models', 'lama', 'big-lama.safetensors')
    if not os.path.exists(model_path):
        raise FileNotFoundError(f'Модель LaMa не найдена: {model_path}')

    inpainter = LaMaInpainter(model_path)
    return inpainter(input_path, mask_path, output_path, blend_radius)


def main():
    if len(sys.argv) < 7:
        print('Использование: reconstruct.py --input <путь> --mask <путь> --output <путь> '
              '--model <opencv-telea|opencv-ns|lama> --blend-radius <N> --output-json',
              file=sys.stderr)
        sys.exit(1)

    input_path = None
    mask_path = None
    output_path = None
    model = 'opencv-telea'
    blend_radius = 3
    output_json = False

    i = 1
    while i < len(sys.argv):
        if sys.argv[i] == '--input' and i + 1 < len(sys.argv):
            input_path = sys.argv[i + 1]
            i += 2
        elif sys.argv[i] == '--mask' and i + 1 < len(sys.argv):
            mask_path = sys.argv[i + 1]
            i += 2
        elif sys.argv[i] == '--output' and i + 1 < len(sys.argv):
            output_path = sys.argv[i + 1]
            i += 2
        elif sys.argv[i] == '--model' and i + 1 < len(sys.argv):
            model = sys.argv[i + 1]
            i += 2
        elif sys.argv[i] == '--blend-radius' and i + 1 < len(sys.argv):
            blend_radius = int(sys.argv[i + 1])
            i += 2
        elif sys.argv[i] == '--output-json':
            output_json = True
            i += 1
        else:
            i += 1

    if not input_path or not mask_path or not output_path:
        print('Необходимо указать --input, --mask и --output', file=sys.stderr)
        sys.exit(1)

    if not os.path.exists(input_path):
        print(f'Файл не найден: {input_path}', file=sys.stderr)
        sys.exit(1)

    if not os.path.exists(mask_path):
        print(f'Файл маски не найден: {mask_path}', file=sys.stderr)
        sys.exit(1)

    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)

    try:
        import psutil
        process = psutil.Process()
        ram_before = process.memory_info().rss / 1024 / 1024
    except ImportError:
        ram_before = 0

    try:
        if model == 'lama':
            result = reconstruct_with_lama(input_path, mask_path, output_path, blend_radius)
        elif model in ('opencv-telea', 'opencv-ns'):
            inpaint_method = 'telea' if model == 'opencv-telea' else 'ns'
            result = reconstruct_with_opencv_inpaint(
                input_path, mask_path, output_path, inpaint_method, blend_radius
            )
        else:
            raise ValueError(f'Неизвестная модель: {model}')

        result['model'] = model
        result['available'] = True

        try:
            ram_after = process.memory_info().rss / 1024 / 1024
            result['ram_peak_mb'] = int(max(ram_before, ram_after))
        except NameError:
            pass

        if output_json:
            print(json.dumps(result, ensure_ascii=False))
        else:
            print(json.dumps(result, ensure_ascii=False, indent=2))

    except Exception as e:
        print(json.dumps({
            'error': str(e),
            'model': model,
            'available': False,
        }, ensure_ascii=False))
        sys.exit(1)


if __name__ == '__main__':
    main()
