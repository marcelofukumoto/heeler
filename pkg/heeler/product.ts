import { IPlugin } from '@shell/core/types';
import { PRODUCT, PAGE_ROUTE, BLANK_CLUSTER } from './routing';

/**
 * Heeler in the product menu. It owns no cluster and no navigation of its own: its one page draws
 * everything (see routing.ts).
 */
export function init($plugin: IPlugin, store: unknown): void {
  const { product } = $plugin.DSL(store, PRODUCT);

  product({
    svg:                 require('./assets/heeler.svg'),
    inStore:             'management',
    weight:              98,
    showClusterSwitcher: false,
    to:                  { name: PAGE_ROUTE, params: { product: PRODUCT, cluster: BLANK_CLUSTER } },
  });
}
