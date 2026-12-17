// Heeler: chats with the agent, and the GitHub work they are about.
import { IPlugin } from '@shell/core/types';
import routes from './routing';

export default function(plugin: IPlugin): void {
  plugin.metadata = require('./package.json');
  plugin.addProduct(require('./product'));
  plugin.addRoutes(routes);
}
