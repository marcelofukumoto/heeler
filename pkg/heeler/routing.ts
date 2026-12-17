import { PluginRouteRecordRaw } from '@shell/core/types';

export const PRODUCT = 'heeler';
export const BLANK_CLUSTER = '_';
export const PAGE_ROUTE = `${ PRODUCT }-c-cluster`;

const Heeler = () => import(/* webpackChunkName: "heeler" */ './pages/Heeler.vue');

/**
 * One page, on the shell's `blank` template: no Rancher side nav and no centred panel, because a
 * chat list and a chat want the whole window. The page draws its own top bar, with a way back.
 * Which chat is open is the URL's hash, never a path segment: a path change remounts the page.
 */
const routes: PluginRouteRecordRaw[] = [
  {
    parent: 'blank',
    route:  {
      name:      PAGE_ROUTE,
      path:      `/${ PRODUCT }/c/:cluster`,
      component: Heeler,
      meta:      { product: PRODUCT, cluster: BLANK_CLUSTER },
    },
  },
];

export default routes;
