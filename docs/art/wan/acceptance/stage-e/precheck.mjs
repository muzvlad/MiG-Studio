import { writeFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

/**
 * Предварительная проверка перед единственной контрольной генерацией.
 * Пишет precheck.json в каталог артефактов этапа E.
 */

const studio = 'http://127.0.0.1:3210';
const comfy = 'http://127.0.0.1:8188';
const projectId = '6d9b0f1e-0000-4000-8000-000000000001';
const artifacts =
  'E:\\Projects\\MiG-Studio\\docs\\art\\wan\\acceptance\\stage-e';

const requiredNodes = [
  'UNETLoader',
  'CLIPLoader',
  'VAELoader',
  'ModelSamplingSD3',
  'KSampler',
  'Wan22ImageToVideoLatent',
  'VAEDecode',
  'CreateVideo',
  'SaveVideo',
];

const comfyRoot = 'E:\\Projects\\MiG-Studio\\tools\\comfyui\\ComfyUI';

const getJson = async (url, headers = {}) => {
  const response = await fetch(url, { headers });
  return { status: response.status, body: await response.json() };
};

const powerShell = (script) =>
  execFileSync(
    'powershell',
    ['-NoProfile', '-Command', script],
    { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 },
  ).trim();

const health = await getJson(`${studio}/api/v1/health`);
const videoStatus = await getJson(`${studio}/api/v1/video/status`, {
  'X-Mig-Request': '1',
});
const models = await getJson(`${studio}/api/v1/video/models`, {
  'X-Mig-Request': '1',
});
const comfyStats = await getJson(`${comfy}/system_stats`);
const comfyQueue = await getJson(`${comfy}/queue`);
const objectInfo = await getJson(`${comfy}/object_info`);

const missingNodes = requiredNodes.filter(
  (node) => !(node in objectInfo.body),
);

const model = models.body.items.find(
  (item) => item.id === '8e2f9725-85d5-4a48-b6ab-93605232ea00',
);

const componentFiles = [
  ['diffusionModel', 'models/diffusion_models', model.diffusionModel.fileName],
  ['textEncoder', 'models/text_encoders', model.textEncoder.fileName],
  ['vae', 'models/vae', model.vae.fileName],
].map(([component, directory, fileName]) => {
  const path = `${comfyRoot}\\${directory}\\${fileName}`;
  try {
    const stats = statSync(path);
    return {
      component,
      path,
      sizeBytes: stats.size,
      sizeMatchesRecord:
        component === 'diffusionModel'
          ? stats.size === model.diffusionModel.sizeBytes
          : component === 'textEncoder'
            ? stats.size === model.textEncoder.sizeBytes
            : stats.size === model.vae.sizeBytes,
    };
  } catch (error) {
    return { component, path, error: error.message };
  }
});

const os = JSON.parse(
  powerShell(
    '$o=Get-CimInstance Win32_OperatingSystem; @{totalGiB=[math]::Round($o.TotalVisibleMemorySize/1MB,2);freeGiB=[math]::Round($o.FreePhysicalMemory/1MB,2)} | ConvertTo-Json -Compress',
  ),
);

const gpu = powerShell(
  'nvidia-smi --query-gpu=name,memory.total,memory.used,memory.free,utilization.gpu,temperature.gpu,driver_version --format=csv,noheader',
);

const disk = JSON.parse(
  powerShell(
    '$d=Get-PSDrive E; @{usedBytes=$d.Used;freeBytes=$d.Free} | ConvertTo-Json -Compress',
  ),
);

const pagefile = JSON.parse(
  powerShell(
    'Get-CimInstance Win32_PageFileUsage | Select-Object Name,AllocatedBaseSize,CurrentUsage | ConvertTo-Json -Compress',
  ),
);

const activeJobs = JSON.parse(
  powerShell(
    'chcp 65001 > $null; $env:PYTHONIOENCODING="utf-8"; cd E:\\Projects\\MiG-Studio; node C:\\Users\\user\\AppData\\Local\\Temp\\opencode\\list-active-jobs.mjs',
  ),
);

const precheck = {
  checkedAt: new Date().toISOString(),
  studio: {
    health,
    videoStatus,
    model: {
      id: model.id,
      name: model.name,
      provider: model.provider,
      version: model.version,
      status: model.status,
      availability: model.availability,
      commercialUseStatus: model.commercialUseStatus,
      licenseId: model.licenseId,
      diffusionModel: model.diffusionModel,
      textEncoder: model.textEncoder,
      vae: model.vae,
    },
  },
  comfyUi: {
    version: comfyStats.body.system.comfyui_version,
    requiredFrontendVersion: comfyStats.body.system.required_frontend_version,
    pythonVersion: comfyStats.body.system.python_version,
    pytorchVersion: comfyStats.body.system.pytorch_version,
    devices: comfyStats.body.devices,
    queueRunning: comfyQueue.body.queue_running.length,
    queuePending: comfyQueue.body.queue_pending.length,
    requiredNodeClasses: requiredNodes,
    missingNodeClasses: missingNodes,
    objectInfoNodeCount: Object.keys(objectInfo.body).length,
  },
  modelFiles: componentFiles,
  resources: {
    ram: os,
    gpu: gpu.split(',').map((part) => part.trim()),
    diskE: disk,
    pagefile,
  },
  activeJobs,
};

writeFileSync(
  `${artifacts}\\precheck.json`,
  JSON.stringify(precheck, null, 2),
  'utf8',
);

console.log(
  JSON.stringify(
    {
      studioHealth: health.body,
      videoStatus: videoStatus.body,
      model: {
        status: model.status,
        availability: model.availability,
        components: {
          diffusion: model.diffusionModel.status,
          textEncoder: model.textEncoder.status,
          vae: model.vae.status,
        },
      },
      comfyUi: precheck.comfyUi,
      modelFiles: componentFiles,
      resources: precheck.resources,
      activeJobs,
    },
    null,
    2,
  ),
);
