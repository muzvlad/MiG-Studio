/**
 * Точка входа frontend.
 *
 * Здесь создаются единственные экземпляры клиента API и стора, подключается
 * роутер. Компоненты получают зависимости через provide/inject и Pinia, а не
 * создают их сами (§5.1, §5.3).
 */
import { createApp } from 'vue';
import { createPinia } from 'pinia';

import './styles/tokens.css';
import './shared/ui/ui.css';
import App from './App.vue';
import { apiBaseUrl } from './app/config';
import { router } from './app/router';
import { createApiClient } from './shared/api/client';

const app = createApp(App, { api: createApiClient({ baseUrl: apiBaseUrl }) });

app.use(createPinia());
app.use(router);

app.mount('#app');
