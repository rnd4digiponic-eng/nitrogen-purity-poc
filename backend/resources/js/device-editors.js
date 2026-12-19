import {setupConfigurationWorkbench} from './configuration-workbench.js';
import {setupWifiWorkbench} from './wifi-workbench.js';
export {configChanges} from './configuration-workbench.js';
export {wifiPayload} from './wifi-workbench.js';

export function setupDeviceEditors(options) {
    const config = setupConfigurationWorkbench(options);
    const wifi = setupWifiWorkbench(options);
    return {config:config.config, configurationProjection:config.projection, wifi};
}
