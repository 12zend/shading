import {installDefaultFontFaces} from './default-fonts';

/**
 * Install the default font faces and the VM's Movie/Shading features.
 *
 * @param {object} vm VM instance to extend
 * @returns {object} the extended VM instance
 */
const installShadingFeatures = vm => {
    installDefaultFontFaces();
    return vm.installShadingFeatures();
};

export default installShadingFeatures;
