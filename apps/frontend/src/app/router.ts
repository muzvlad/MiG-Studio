/**
 * Маршруты студии.
 *
 * Разделы соответствуют рабочему пространству производства (§5.4): обзор,
 * проекты, Bible, персонажи, эпизоды, производственная страница эпизода,
 * сценарий и раскадровка, локации, материалы, канонические материалы,
 * карантин, задачи и диагностика. Страницы загружаются лениво: первичный
 * экран не тянет код всех разделов.
 */
import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'dashboard',
    component: () => import('../modules/dashboard/DashboardPage.vue'),
  },
  {
    path: '/projects',
    name: 'projects',
    component: () => import('../modules/projects/ProjectsPage.vue'),
  },
  {
    path: '/projects/:projectId/bible',
    name: 'bible',
    component: () => import('../modules/bible/BiblePage.vue'),
    props: true,
  },
  {
    path: '/projects/:projectId/characters',
    name: 'characters',
    component: () => import('../modules/characters/CharactersPage.vue'),
    props: true,
  },
  {
    path: '/projects/:projectId/characters/:characterId/production',
    name: 'character-production',
    component: () => import('../modules/characters/CharacterProductionPage.vue'),
    props: true,
  },
  {
    path: '/projects/:projectId/animation-clips',
    name: 'animation-clips',
    component: () => import('../modules/animations/AnimationClipsPage.vue'),
    props: true,
  },
  {
    path: '/projects/:projectId/episodes',
    name: 'episodes',
    component: () => import('../modules/episodes/EpisodesPage.vue'),
    props: true,
  },
  {
    path: '/projects/:projectId/episodes/:episodeId',
    name: 'episode',
    component: () => import('../modules/episodes/EpisodePage.vue'),
    props: true,
  },
  {
    path: '/projects/:projectId/episodes/:episodeId/storyboard',
    name: 'storyboard',
    component: () => import('../modules/storyboard/StoryboardPage.vue'),
    props: true,
  },
  {
    path: '/projects/:projectId/episodes/:episodeId/assembly',
    name: 'episode-assembly',
    component: () => import('../modules/assembly/AssemblyPage.vue'),
    props: true,
  },
  {
    path: '/projects/:projectId/locations',
    name: 'locations',
    component: () => import('../modules/storyboard/LocationsPage.vue'),
    props: true,
  },
  {
    path: '/projects/:projectId/generation',
    name: 'generation',
    component: () => import('../modules/generation/GenerationPage.vue'),
    props: true,
  },
  {
    path: '/projects/:projectId/animation-core-test',
    name: 'animation-core-test',
    component: () => import('../modules/animation-core-test/AnimationCoreTestPage.vue'),
    props: true,
  },
  {
    path: '/projects/:projectId/assets',
    name: 'assets',
    component: () => import('../modules/assets/AssetsPage.vue'),
    props: true,
  },
  {
    path: '/projects/:projectId/asset-pipeline',
    name: 'asset-pipeline',
    component: () => import('../modules/asset-pipeline/AssetPipelinePage.vue'),
    props: true,
  },
  {
    path: '/projects/:projectId/assets/:assetId',
    name: 'asset',
    component: () => import('../modules/assets/AssetPage.vue'),
    props: true,
  },
  {
    path: '/projects/:projectId/canonical',
    name: 'canonical',
    component: () => import('../modules/canonical/CanonicalPage.vue'),
    props: true,
  },
  {
    path: '/quarantine',
    name: 'quarantine',
    component: () => import('../modules/deletion/QuarantinePage.vue'),
  },
  {
    path: '/jobs',
    name: 'jobs',
    component: () => import('../modules/jobs/JobsPage.vue'),
  },
  {
    path: '/jobs/:jobId',
    name: 'job',
    component: () => import('../modules/jobs/JobPage.vue'),
    props: true,
  },
  {
    path: '/settings',
    name: 'settings',
    component: () => import('../modules/settings/SettingsPage.vue'),
  },
  {
    path: '/:pathMatch(.*)*',
    redirect: { name: 'dashboard' },
  },
];

export const router = createRouter({
  history: createWebHistory(),
  routes,
});
