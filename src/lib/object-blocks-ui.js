import {
    DRAW_SOURCES,
    COSTUME_GROUP_SOURCE,
    PRIMARY,
    SECONDARY,
    SHAPE_TYPES,
    SOUND_SOURCE,
    TERTIARY,
    decodeDrawAsset,
    encodeDrawAsset,
    normalizeShapeType
} from '../../scratch-vm/src/lib/object-blocks';
import installObjectCompositionBlockDefinitions from './object-composition-blocks-ui';
import {DEFAULT_FONTS} from './default-fonts';
import log from './log';
import {localize, resolveLocale} from '../../scratch-vm/src/lib/movie-block-l10n';

import styles from './object-blocks-ui.css';

const IMPORT_VALUE = '__movie_import__';
// The draw block's media is a reporter-accepting menu input, so variables and other reporters can choose it.
const DRAW_MEDIA_MENU = 'objects_menu_media';
const SOURCE_LABELS = {
    costume: 'Costume',
    [COSTUME_GROUP_SOURCE]: 'Costume group',
    model: 'Model',
    [SOUND_SOURCE]: 'Sound',
    text: 'Font',
    video: 'Video'
};
const IMPORT_ACCEPT = [
    '.svg', '.png', '.bmp', '.jpg', '.jpeg', '.jfif', '.webp', '.gif', '.exr',
    '.mp4', '.webm', '.ogv', '.mov',
    '.ttf', '.otf', '.woff', '.woff2',
    '.wav', '.mp3', '.ogg', '.oga', '.flac', '.aac', '.m4a',
    '.glb', '.pmx', '.fbx', '.obj', '.mtl',
    '.spa', '.sph', '.tga', '.vmd', '.vpd'
].join(',');
const FONT_IMPORT_ACCEPT = '.ttf,.otf,.woff,.woff2';

const MEDIA_FIELD_ICON = `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="white" stroke-width="1.5">' +
    '<rect x="1.75" y="1.75" width="5" height="5" rx="1"/><rect x="9.25" y="1.75" width="5" height="5" rx="1"/>' +
    '<rect x="1.75" y="9.25" width="5" height="5" rx="1"/><rect x="9.25" y="9.25" width="5" height="5" rx="1"/>' +
    '</svg>'
)}`;

const createSvgIcon = (path, className) => {
    const namespace = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(namespace, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', className);
    svg.setAttribute('fill', 'none');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('stroke-width', '2');
    const shape = document.createElementNS(namespace, 'path');
    shape.setAttribute('d', path);
    svg.appendChild(shape);
    return svg;
};

const getFieldSourceBlock = field => {
    if (field && typeof field.getSourceBlock === 'function') return field.getSourceBlock();
    return field && field.sourceBlock_;
};

const getDrawBlock = block => {
    if (block && block.type === DRAW_MEDIA_MENU && typeof block.getParent === 'function') {
        return block.getParent() || block;
    }
    return block;
};

const getDrawAssetValue = block => {
    if (!block) return '';
    if (typeof block.getDrawAssetValue_ === 'function') return block.getDrawAssetValue_();
    return block.getFieldValue('ASSET');
};

/**
 * Fonts that text can be drawn with: the generic families, the bundled default fonts and the project's fonts.
 * @param {object} vm VM.
 * @returns {Array<object>} {name, value, family?, deletable?, index?}; value is what a draw stores.
 */
const getTextFontOptions = vm => {
    const fonts = [
        {name: 'Sans Serif', value: 'sans-serif'},
        {name: 'Serif', value: 'serif'},
        {name: 'Monospace', value: 'monospace'},
        ...DEFAULT_FONTS.map(font => ({name: font.name, value: font.name}))
    ];
    const fontManager = vm && vm.runtime && vm.runtime.fontManager;
    if (fontManager && typeof fontManager.getFonts === 'function') {
        fontManager.getFonts().forEach((font, index) => fonts.push({
            deletable: true,
            family: font.family || font.name,
            index,
            name: font.name,
            value: font.name
        }));
    }
    return fonts;
};

const getAssetItems = vm => {
    // Read the live VM each time the picker is opened so Costume tab edits are reflected here.
    const items = [];
    const addItems = (source, assets, makeItem = () => ({})) => {
        assets.forEach((asset, index) => {
            const name = typeof asset === 'string' ? asset : asset.name;
            if (!name) return;
            items.push(Object.assign({
                deletable: false,
                index,
                label: SOURCE_LABELS[source],
                name,
                source,
                value: encodeDrawAsset(source, name)
            }, makeItem(asset, index)));
        });
    };

    const target = vm.editingTarget;
    const manager = vm.runtime && vm.runtime.movieAssetManager;
    if (target && typeof target.getCostumes === 'function') {
        const costumes = target.getCostumes();
        addItems('costume', costumes, costume => {
            let previewUrl = '';
            try {
                if (costume.asset && typeof costume.asset.encodeDataURI === 'function') {
                    previewUrl = costume.asset.encodeDataURI();
                }
            } catch (error) { // A missing preview must not make the media itself unavailable.
                log.warn(error);
            }
            return {
                assetId: costume.assetId,
                costume,
                deletable: costumes.length > 1,
                details: costume.size ? `${Math.ceil(costume.size[0] / (costume.bitmapResolution || 1))} × ${
                    Math.ceil(costume.size[1] / (costume.bitmapResolution || 1))}` : '',
                previewType: 'image',
                previewUrl
            };
        });
        if (manager && typeof manager.getCostumeGroups === 'function') {
            const groups = manager.getCostumeGroups(target);
            addItems(COSTUME_GROUP_SOURCE, groups, group => {
                const groupCostumes = typeof manager.getCostumeGroupCostumes === 'function' ?
                    manager.getCostumeGroupCostumes(target, group) : [];
                const firstCostume = groupCostumes[0];
                let previewUrl = '';
                try {
                    if (firstCostume && firstCostume.asset &&
                        typeof firstCostume.asset.encodeDataURI === 'function') {
                        previewUrl = firstCostume.asset.encodeDataURI();
                    }
                } catch (error) { // A missing preview must not make the group unavailable.
                    log.warn(error);
                }
                return {
                    deletable: true,
                    details: `${groupCostumes.length || (group.costumeAssetIds || []).length} frames`,
                    group,
                    previewType: 'image',
                    previewUrl
                };
            });
        }
    }
    if (manager && target) {
        addItems('video', manager.getVideos(target), video => ({
            deletable: true,
            previewType: 'video',
            previewUrl: video.url
        }));
        addItems('model', manager.getModels(target), model => ({
            deletable: true,
            model,
            previewType: 'model'
        }));
    }
    if (target && typeof target.getSounds === 'function') {
        addItems(SOUND_SOURCE, target.getSounds(), sound => ({
            deletable: true,
            details: sound.sampleCount && sound.rate ? `${(sound.sampleCount / sound.rate).toFixed(1)} s` : '',
            previewType: 'sound'
        }));
    }

    getTextFontOptions(vm).forEach(font => items.push({
        family: font.family || font.value,
        label: SOURCE_LABELS.text,
        name: font.name,
        previewType: 'font',
        source: 'text',
        value: encodeDrawAsset('text', font.value),
        deletable: Boolean(font.deletable),
        index: font.index
    }));

    return items;
};

/**
 * Font picker items: the same font cards the draw picker shows, but a font menu stores the plain font value.
 * @param {object} vm VM.
 * @returns {Array<object>} Picker items.
 */
const getFontItems = vm => getTextFontOptions(vm).map(font => ({
    deletable: Boolean(font.deletable),
    family: font.family || font.value,
    index: font.index,
    label: SOURCE_LABELS.text,
    name: font.name,
    previewType: 'font',
    source: 'text',
    value: font.value
}));

const getAssetOptions = vm => [
    ['Import', IMPORT_VALUE],
    ...getAssetItems(vm).map(item => [`${item.label}: ${item.name}`, item.value])
];

const modelHasFrames = model => {
    if (!model) return false;
    return (Array.isArray(model.motions) &&
        model.motions.some(motion => Number(motion && motion.frameCount) > 0)) ||
        Number(model.animationCount) > 0;
};

const normalizeVideoMode = mode => (
    String(mode || '').toLowerCase() === 'video' ? 'video' : 'sequence'
);

const drawSelectionUsesFrame = (vm, source, asset, videoMode = 'sequence') => {
    if (source === COSTUME_GROUP_SOURCE) return true;
    if (source === 'video') return normalizeVideoMode(videoMode) === 'sequence';
    if (source !== 'model') return false;
    const manager = vm.runtime && vm.runtime.movieAssetManager;
    const target = vm.editingTarget;
    if (!manager || !target || typeof manager.getModels !== 'function') return false;
    return modelHasFrames(manager.getModels(target).find(model => model.name === asset));
};

const getDrawInputVisibility = (vm, source, asset, videoMode) => {
    const isVideo = source === 'video';
    const isSound = source === SOUND_SOURCE;
    const normalizedMode = normalizeVideoMode(videoMode);
    const playsVideo = isVideo && normalizedMode === 'video';
    return {
        frame: drawSelectionUsesFrame(vm, source, asset, normalizedMode),
        speed: playsVideo || isSound,
        text: source === 'text',
        // A sound has no picture, so its layer only keeps the speed, volume and time inputs.
        transform: !isSound,
        videoMode: isVideo,
        volume: playsVideo || isSound
    };
};

const isCostumeItem = item => item && (
    item.source === 'costume' || item.source === COSTUME_GROUP_SOURCE
);

const matchesFilter = (item, filter) => {
    if (filter === 'all') return true;
    return filter === 'costume' ? isCostumeItem(item) : item.source === filter;
};

const SEARCH_THRESHOLD = 8;
const DELETE_CONFIRM_MS = 3000;

const deleteAsset = (vm, item) => {
    if (!item || !item.deletable) return false;
    const target = vm.editingTarget;
    const manager = vm.runtime && vm.runtime.movieAssetManager;
    if (item.source === 'costume') {
        if (!target || typeof target.getCostumes !== 'function' || target.getCostumes().length <= 1 ||
            typeof vm.deleteCostume !== 'function') return false;
        const deleted = Boolean(vm.deleteCostume(item.index));
        if (deleted && manager && typeof manager.removeCostumeFromGroups === 'function') {
            manager.removeCostumeFromGroups(target, item.assetId || item.name);
        }
        return deleted;
    }
    if (item.source === COSTUME_GROUP_SOURCE && manager && target &&
        typeof manager.deleteCostumeGroup === 'function') {
        return manager.deleteCostumeGroup(target.id, item.index);
    }
    if (item.source === 'video' && manager && target && typeof manager.deleteVideo === 'function') {
        manager.deleteVideo(target.id, item.index);
        return true;
    }
    if (item.source === 'model' && manager && target && typeof manager.deleteModel === 'function') {
        manager.deleteModel(target.id, item.index);
        return true;
    }
    if (item.source === SOUND_SOURCE && typeof vm.deleteSound === 'function') {
        vm.deleteSound(item.index);
        return true;
    }
    if (item.source === 'text' && manager && typeof manager.deleteFont === 'function') {
        manager.deleteFont(item.index);
        return true;
    }
    return false;
};

const getLiveBlock = (block, workspace = block && block.workspace) => {
    if (!block) return null;
    if (workspace && block.id && typeof workspace.getBlockById === 'function') {
        return workspace.getBlockById(block.id) || block;
    }
    return block;
};

const getImportedBlock = (ScratchBlocks, block, originalWorkspace) => {
    if (ScratchBlocks && typeof ScratchBlocks.getMainWorkspace === 'function' && block && block.id) {
        const mainWorkspace = ScratchBlocks.getMainWorkspace();
        if (mainWorkspace && typeof mainWorkspace.getBlockById === 'function') {
            const mainBlock = mainWorkspace.getBlockById(block.id);
            if (mainBlock) return mainBlock;
        }
    }
    return getLiveBlock(block, originalWorkspace);
};

const persistDrawAsset = (vm, block, source, asset) => {
    const value = encodeDrawAsset(source, asset);
    const target = vm.editingTarget;
    const blocks = target && target.blocks;
    const storedBlock = blocks && block && block.id && typeof blocks.getBlock === 'function' ?
        blocks.getBlock(block.id) : null;
    if (storedBlock && typeof blocks.changeBlock === 'function') {
        blocks.changeBlock({
            element: 'field',
            id: block.id,
            name: 'SOURCE',
            value: source
        });
        const mediaInput = storedBlock.inputs && storedBlock.inputs.ASSET;
        blocks.changeBlock({
            element: 'field',
            id: (mediaInput && mediaInput.shadow) || block.id,
            name: 'ASSET',
            value
        });
    }

    const liveBlock = getLiveBlock(block);
    if (liveBlock && typeof liveBlock.setDrawAsset_ === 'function') {
        liveBlock.objectDrawImportError_ = null;
        liveBlock.setDrawAsset_(source, asset);
    }
    return liveBlock;
};

const showImportError = (block, error) => {
    const message = error && error.message ? error.message : String(error);
    const liveBlock = getLiveBlock(block);
    if (liveBlock) {
        liveBlock.objectDrawImportError_ = message;
        if (typeof liveBlock.setWarningText === 'function') liveBlock.setWarningText(null);
    }
    log.error(error);
};

const importDrawFiles = (vm, block, ScratchBlocks, files) => {
    const manager = vm.runtime && vm.runtime.movieAssetManager;
    const target = vm.editingTarget;
    if (!manager || typeof manager.importFiles !== 'function' || !target) {
        showImportError(block, new Error('Select an object before importing an asset.'));
        return;
    }
    const importedFiles = Array.from(files || []);
    if (!importedFiles.length) return;

    const selection = decodeDrawAsset(
        getDrawAssetValue(block),
        block.getFieldValue('SOURCE') || block.objectDrawSource_
    );
    // Importing an asset refreshes Blockly before this promise resolves. Keep
    // the workspace reference so we can find the replacement block by its ID.
    const workspace = block.workspace;
    const currentBlock = getImportedBlock(ScratchBlocks, block, workspace);
    if (currentBlock) {
        currentBlock.objectDrawImportError_ = null;
        if (typeof currentBlock.setWarningText === 'function') currentBlock.setWarningText(null);
    }
    manager.importFiles(target.id, importedFiles, {
        modelName: selection.source === 'model' ? selection.asset : ''
    }).then(imported => {
        const drawable = imported.slice().reverse()
            .find(asset => DRAW_SOURCES.includes(asset.source));
        if (drawable) {
            persistDrawAsset(
                vm,
                getImportedBlock(ScratchBlocks, block, workspace),
                drawable.source,
                drawable.name
            );
        }
    }, error => showImportError(block, error));
};

const getClipboardFiles = clipboardData => {
    if (!clipboardData) return [];
    const files = Array.from(clipboardData.files || []);
    if (files.length) return files;
    return Array.from(clipboardData.items || [])
        .filter(item => item && item.kind === 'file' && typeof item.getAsFile === 'function')
        .map(item => item.getAsFile())
        .filter(Boolean);
};

const hasFileTransfer = dataTransfer => (
    Boolean(dataTransfer) && Array.from(dataTransfer.types || []).includes('Files')
);

const chooseFiles = (accept, onFiles) => {
    const input = document.createElement('input');
    input.accept = accept;
    input.multiple = true;
    input.type = 'file';
    input.style.display = 'none';
    const cleanup = () => {
        if (input.parentNode) input.parentNode.removeChild(input);
    };
    input.addEventListener('cancel', cleanup);
    input.addEventListener('change', () => {
        const selectedFiles = Array.from(input.files || []);
        cleanup();
        if (!selectedFiles.length) return;
        onFiles(selectedFiles);
    });
    document.body.appendChild(input);
    input.click();
};

const openImportPicker = (vm, block, ScratchBlocks, files = []) => {
    const importedFiles = Array.from(files || []);
    if (importedFiles.length) {
        importDrawFiles(vm, block, ScratchBlocks, importedFiles);
        return;
    }
    if (typeof document === 'undefined' || !document.body) return;
    const manager = vm.runtime && vm.runtime.movieAssetManager;
    const target = vm.editingTarget;
    if (!manager || typeof manager.importFiles !== 'function' || !target) {
        showImportError(block, new Error('Select an object before importing an asset.'));
        return;
    }

    chooseFiles(IMPORT_ACCEPT, selectedFiles => importDrawFiles(vm, block, ScratchBlocks, selectedFiles));
};

/**
 * Store a font menu's value in the VM and on the live block (which may be a replacement after an import refresh).
 * @param {object} vm VM.
 * @param {object} ScratchBlocks scratch-blocks.
 * @param {object} block Font menu block.
 * @param {string} fieldName Menu field name.
 * @param {string} value Font value.
 */
const persistFontValue = (vm, ScratchBlocks, block, fieldName, value) => {
    const target = vm.editingTarget;
    const blocks = target && target.blocks;
    if (blocks && block && block.id && typeof blocks.getBlock === 'function' && blocks.getBlock(block.id) &&
        typeof blocks.changeBlock === 'function') {
        blocks.changeBlock({element: 'field', id: block.id, name: fieldName, value});
    }
    const liveBlock = getImportedBlock(ScratchBlocks, block, block && block.workspace);
    if (liveBlock) {
        liveBlock.objectDrawImportError_ = null;
        if (typeof liveBlock.setFieldValue === 'function') liveBlock.setFieldValue(value, fieldName);
    }
};

const importFontFiles = (vm, ScratchBlocks, block, fieldName, files) => {
    const manager = vm.runtime && vm.runtime.movieAssetManager;
    const target = vm.editingTarget;
    if (!manager || typeof manager.importFiles !== 'function' || !target) {
        showImportError(block, new Error('Select an object before importing a font.'));
        return;
    }
    const importedFiles = Array.from(files || []);
    if (!importedFiles.length) return;
    if (block) block.objectDrawImportError_ = null;
    manager.importFiles(target.id, importedFiles).then(imported => {
        const font = imported.slice().reverse()
            .find(asset => asset.source === 'text');
        if (font) persistFontValue(vm, ScratchBlocks, block, fieldName, font.name);
    }, error => showImportError(block, error));
};

/**
 * The draw block's media picker field. `pickerKind` turns it into a picker for one kind of media:
 * {kind: 'font', fieldName} lists only fonts, stores the plain font value in the menu block's `fieldName` field and
 * imports font files into that menu.
 * @param {object} ScratchBlocks scratch-blocks.
 * @param {object} vm VM.
 * @param {Function} assetOptions Dropdown options.
 * @param {Function} assetValidator Dropdown validator.
 * @param {object} [pickerKind] Picker kind.
 * @returns {Function} Field class.
 */
const createMediaField = (ScratchBlocks, vm, assetOptions, assetValidator, pickerKind = {}) => {
    const fontsOnly = pickerKind.kind === 'font';
    class MediaField extends ScratchBlocks.FieldDropdown {
        constructor () {
            super(assetOptions, assetValidator);
            this.previewRenderers_ = [];
            this.previewVersion_ = 0;
        }

        init () {
            super.init();
            if (this.arrow_) {
                this.arrowSize_ = 14;
                this.arrow_.setAttribute('height', `${this.arrowSize_}px`);
                this.arrow_.setAttribute('width', `${this.arrowSize_}px`);
                this.arrow_.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', MEDIA_FIELD_ICON);
            }
        }

        getDrawBlock_ () {
            return getDrawBlock(getLiveBlock(this.sourceBlock_));
        }

        importFiles_ (files = []) {
            if (!fontsOnly) {
                openImportPicker(vm, this.getDrawBlock_(), ScratchBlocks, files);
                return;
            }
            const block = getLiveBlock(this.sourceBlock_);
            const importFonts = selected => importFontFiles(vm, ScratchBlocks, block, pickerKind.fieldName, selected);
            if (files.length) importFonts(files);
            else if (typeof document !== 'undefined' && document.body) chooseFiles(FONT_IMPORT_ACCEPT, importFonts);
        }

        refreshDisplay_ () {
            const selectedOption = this.getOptions().find(option => option[1] === this.getValue());
            if (selectedOption) this.setText(selectedOption[0]);
        }

        disposePreviews_ () {
            this.previewVersion_++;
            this.previewRenderers_.forEach(renderer => renderer.dispose());
            this.previewRenderers_ = [];
        }

        removeOutsideCloseListener_ () {
            if (!this.outsideCloseListener_ || typeof document === 'undefined') return;
            document.removeEventListener('pointerdown', this.outsideCloseListener_, true);
            this.outsideCloseListener_ = null;
        }

        onHide () {
            this.removeOutsideCloseListener_();
            this.disposePreviews_();
            super.onHide();
        }

        showEditor_ () {
            const items = fontsOnly ? getFontItems(vm) : getAssetItems(vm);
            const manager = vm.runtime && vm.runtime.movieAssetManager;
            this.dropDownOpen_ = true;
            ScratchBlocks.DropDownDiv.hideWithoutAnimation();
            ScratchBlocks.DropDownDiv.clearContent();

            const content = ScratchBlocks.DropDownDiv.getContentDiv();
            const picker = document.createElement('section');
            picker.className = styles.mediaPicker;
            picker.setAttribute('aria-label', fontsOnly ? 'Choose a font' : 'Choose media for draw');
            const boundsElement = this.sourceBlock_.workspace.getParentSvg().parentNode;
            const availableWidth = Math.max(240, boundsElement.clientWidth - 16);
            picker.style.setProperty('--media-picker-available-width', `${availableWidth}px`);

            const header = document.createElement('div');
            header.className = styles.mediaHeader;
            const headingGroup = document.createElement('div');
            const heading = document.createElement('h2');
            heading.className = styles.mediaHeading;
            heading.textContent = fontsOnly ? 'Choose font' : 'Choose media';
            const helper = document.createElement('p');
            helper.className = styles.mediaHelper;
            helper.textContent = fontsOnly ? 'Import, drop, or paste font files, then select a font.' :
                'Import, drop, or paste files, then select media or make a costume sequence.';
            headingGroup.appendChild(heading);
            headingGroup.appendChild(helper);
            const importButton = document.createElement('button');
            importButton.className = styles.importButton;
            importButton.type = 'button';
            importButton.appendChild(createSvgIcon('M12 3v12m0-12 4 4m-4-4-4 4M5 14v5h14v-5', styles.buttonIcon));
            importButton.appendChild(document.createTextNode('Import'));
            importButton.addEventListener('click', () => {
                ScratchBlocks.DropDownDiv.hideWithoutAnimation();
                this.importFiles_();
            });
            const headerActions = document.createElement('div');
            headerActions.className = styles.mediaActions;
            const closeButton = document.createElement('button');
            closeButton.className = styles.closeButton;
            closeButton.type = 'button';
            closeButton.title = 'Close';
            closeButton.setAttribute('aria-label', fontsOnly ? 'Close font picker' : 'Close media picker');
            closeButton.appendChild(createSvgIcon('M6 6l12 12M18 6 6 18', styles.closeIcon));
            closeButton.addEventListener('click', () => ScratchBlocks.DropDownDiv.hide());
            headerActions.appendChild(importButton);
            headerActions.appendChild(closeButton);
            header.appendChild(headingGroup);
            header.appendChild(headerActions);
            picker.appendChild(header);

            const sourceBlock = this.getDrawBlock_();
            if (sourceBlock && typeof sourceBlock.setWarningText === 'function') sourceBlock.setWarningText(null);
            if (sourceBlock && sourceBlock.objectDrawImportError_) {
                const importError = document.createElement('div');
                importError.className = styles.importError;
                importError.textContent = `Import failed: ${sourceBlock.objectDrawImportError_}`;
                picker.appendChild(importError);
            }

            const filterBar = document.createElement('div');
            filterBar.className = styles.filterBar;
            const filterChips = document.createElement('div');
            filterChips.className = styles.filterChips;
            filterChips.setAttribute('aria-label', 'Filter media');
            filterChips.setAttribute('role', 'group');
            filterBar.appendChild(filterChips);
            const searchField = document.createElement('label');
            searchField.className = styles.searchField;
            searchField.appendChild(createSvgIcon('m20 20-4.2-4.2M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Z',
                styles.searchIcon));
            const searchInput = document.createElement('input');
            searchInput.className = styles.searchInput;
            searchInput.type = 'search';
            searchInput.placeholder = 'Search';
            searchInput.setAttribute('aria-label', 'Search media by name');
            searchField.appendChild(searchInput);
            // Searching only earns its space once the grid no longer fits at a glance.
            searchField.hidden = items.length <= SEARCH_THRESHOLD;
            filterBar.appendChild(searchField);
            const grid = document.createElement('div');
            grid.className = styles.mediaGrid;
            grid.setAttribute('aria-label', 'Available media');
            grid.setAttribute('role', 'listbox');

            const browserView = document.createElement('div');
            browserView.className = styles.browserView;
            browserView.setAttribute('aria-label', 'Media browser');
            browserView.appendChild(filterBar);

            const costumeSelectionBar = document.createElement('div');
            costumeSelectionBar.className = styles.costumeSelectionBar;
            const costumeSelectionToggle = document.createElement('button');
            costumeSelectionToggle.className = styles.selectionButton;
            costumeSelectionToggle.type = 'button';
            costumeSelectionToggle.setAttribute('aria-label', 'Select costumes for a group');
            costumeSelectionToggle.setAttribute('aria-pressed', 'false');
            costumeSelectionToggle.textContent = 'Select costumes';
            const costumeSelectionHint = document.createElement('span');
            costumeSelectionHint.className = styles.selectionHint;
            costumeSelectionHint.textContent = 'Select 2+ costumes to make a sequence';
            const costumeSelectionTools = document.createElement('div');
            costumeSelectionTools.className = styles.selectionTools;
            const costumeSelectionCount = document.createElement('span');
            costumeSelectionCount.className = styles.selectionCount;
            costumeSelectionCount.setAttribute('aria-live', 'polite');
            const costumeGroupName = document.createElement('input');
            costumeGroupName.className = styles.groupNameInput;
            costumeGroupName.type = 'text';
            costumeGroupName.setAttribute('aria-label', 'Costume group name');
            costumeGroupName.placeholder = 'Group name';
            costumeGroupName.value = 'Costume group';
            const costumeGroupButton = document.createElement('button');
            costumeGroupButton.className = styles.groupButton;
            costumeGroupButton.type = 'button';
            costumeGroupButton.setAttribute('aria-label', 'Group selected costumes');
            costumeGroupButton.textContent = 'Group selected';
            costumeSelectionTools.appendChild(costumeSelectionCount);
            costumeSelectionTools.appendChild(costumeGroupName);
            costumeSelectionTools.appendChild(costumeGroupButton);
            costumeSelectionBar.appendChild(costumeSelectionToggle);
            costumeSelectionBar.appendChild(costumeSelectionHint);
            costumeSelectionBar.appendChild(costumeSelectionTools);
            browserView.appendChild(costumeSelectionBar);
            browserView.appendChild(grid);
            picker.appendChild(browserView);

            const dropOverlay = document.createElement('div');
            dropOverlay.className = styles.dropOverlay;
            dropOverlay.setAttribute('aria-label', 'Drop files to import');
            dropOverlay.setAttribute('aria-hidden', 'true');
            dropOverlay.setAttribute('role', 'status');
            dropOverlay.appendChild(createSvgIcon(
                'M12 3v12m0-12 4 4m-4-4-4 4M5 14v5h14v-5',
                styles.dropIcon
            ));
            const dropLabel = document.createElement('span');
            dropLabel.textContent = 'Drop files to import';
            dropOverlay.appendChild(dropLabel);
            picker.appendChild(dropOverlay);
            content.appendChild(picker);

            const filterOptions = [
                {label: 'All', value: 'all'},
                {label: 'Images', value: 'costume'},
                {label: 'Videos', value: 'video'},
                {label: 'Fonts', value: 'text'},
                {label: '3D', value: 'model'},
                {label: 'Sounds', value: SOUND_SOURCE}
            ].filter(filter => !fontsOnly && items.some(item => matchesFilter(item, filter.value)));
            // A font picker has only one kind of media, so it has no filter chips.
            let activeFilter = 'all';
            let activeFilterButton;
            let searchQuery = '';
            let costumeSelectionMode = false;
            const selectedCostumeValues = new Set();
            let renderedButtons = [];
            const renderGridRef = {current: () => {}};
            const renderGrid = () => renderGridRef.current();

            const selectItem = item => {
                let value = this.callValidator(item.value);
                if (typeof value === 'undefined') value = item.value;
                if (value !== null) {
                    this.setValue(value);
                    this.refreshDisplay_();
                }
                ScratchBlocks.Events.setGroup(false);
            };

            const updateCostumeSelectionControls = () => {
                const canGroupCostumes = Boolean(
                    manager && typeof manager.createCostumeGroup === 'function' &&
                    items.filter(item => item.source === 'costume').length > 1
                );
                costumeSelectionBar.hidden = !canGroupCostumes;
                if (!canGroupCostumes) return;
                costumeSelectionToggle.textContent = costumeSelectionMode ?
                    'Cancel selection' : 'Select costumes';
                costumeSelectionToggle.setAttribute('aria-pressed', String(costumeSelectionMode));
                costumeSelectionHint.textContent = costumeSelectionMode ?
                    'Click costumes to add frames' : 'Select 2+ costumes to make a sequence';
                costumeSelectionTools.hidden = !costumeSelectionMode;
                filterBar.hidden = costumeSelectionMode;
                costumeSelectionCount.textContent = `${selectedCostumeValues.size} selected`;
                costumeGroupButton.disabled = selectedCostumeValues.size < 2;
            };

            const setCostumeSelectionMode = enabled => {
                costumeSelectionMode = enabled;
                if (!enabled) selectedCostumeValues.clear();
                updateCostumeSelectionControls();
                renderGrid();
            };

            const createCostumeGroup = () => {
                const selectedCostumes = items.filter(item => (
                    item.source === 'costume' && selectedCostumeValues.has(item.value)
                ));
                if (selectedCostumes.length < 2 || !manager || !vm.editingTarget) return;
                const group = manager.createCostumeGroup(
                    vm.editingTarget.id,
                    selectedCostumes.map(item => item.assetId || item.name),
                    costumeGroupName.value
                );
                if (!group) return;
                const groupItem = getAssetItems(vm).find(item => (
                    item.source === COSTUME_GROUP_SOURCE && item.name === group.name
                ));
                if (!groupItem) return;
                items.push(groupItem);
                selectedCostumeValues.clear();
                costumeSelectionMode = false;
                costumeGroupName.value = group.name;
                selectItem(groupItem);
                persistDrawAsset(
                    vm,
                    this.getDrawBlock_(),
                    COSTUME_GROUP_SOURCE,
                    group.name
                );
                updateCostumeSelectionControls();
                renderGrid();
            };

            costumeSelectionToggle.addEventListener('click', () => {
                setCostumeSelectionMode(!costumeSelectionMode);
            });
            costumeGroupButton.addEventListener('click', createCostumeGroup);

            const syncRenderedSelection = () => {
                renderedButtons.forEach(button => {
                    const selected = button.objectDrawValue_ === this.getValue();
                    button.setAttribute('aria-selected', String(selected));
                    button.parentNode.classList.toggle(styles.mediaItemSelected, selected);
                    if (selected && !button.objectDrawSelectedCheck_) {
                        const check = document.createElement('span');
                        check.className = styles.selectedCheck;
                        check.appendChild(createSvgIcon('m5 12 4 4L19 6', styles.checkIcon));
                        button.appendChild(check);
                        button.objectDrawSelectedCheck_ = check;
                    } else if (!selected && button.objectDrawSelectedCheck_) {
                        button.removeChild(button.objectDrawSelectedCheck_);
                        button.objectDrawSelectedCheck_ = null;
                    }
                });
            };

            const renderPreview = (item, preview) => {
                if (item.previewType === 'image' && item.previewUrl) {
                    const image = document.createElement('img');
                    image.alt = '';
                    image.loading = 'lazy';
                    image.src = item.previewUrl;
                    preview.appendChild(image);
                } else if (item.previewType === 'video' && item.previewUrl) {
                    const video = document.createElement('video');
                    video.muted = true;
                    video.playsInline = true;
                    video.preload = 'metadata';
                    video.src = item.previewUrl;
                    preview.appendChild(video);
                } else if (item.previewType === 'font') {
                    const sample = document.createElement('span');
                    sample.className = styles.fontSample;
                    sample.style.fontFamily = item.family;
                    sample.textContent = 'Aa';
                    preview.appendChild(sample);
                } else if (item.previewType === 'model') {
                    const canvas = document.createElement('canvas');
                    canvas.className = styles.modelCanvas;
                    canvas.height = 180;
                    canvas.width = 240;
                    preview.appendChild(canvas);
                    if (manager && typeof manager.renderModelPreview === 'function') {
                        const version = this.previewVersion_;
                        manager.renderModelPreview(item.model, canvas).then(renderer => {
                            if (version !== this.previewVersion_ || !canvas.isConnected) {
                                renderer.dispose();
                                return;
                            }
                            this.previewRenderers_.push(renderer);
                            preview.classList.add(styles.previewReady);
                        })
                            .catch(error => log.warn(error));
                    }
                } else if (item.previewType === 'sound') {
                    preview.appendChild(createSvgIcon(
                        'M4 9v6h4l5 4V5L8 9H4zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12',
                        styles.fallbackIcon
                    ));
                } else {
                    preview.appendChild(createSvgIcon(
                        'M4 5h16v14H4zM4 15l4-4 3 3 2-2 7 7M16 9h.01',
                        styles.fallbackIcon
                    ));
                }
            };

            const handleGridKeyDown = event => {
                const currentIndex = renderedButtons.indexOf(document.activeElement);
                if (currentIndex < 0) return;
                let nextIndex = currentIndex;
                if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex++;
                if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex--;
                if (event.key === 'Home') nextIndex = 0;
                if (event.key === 'End') nextIndex = renderedButtons.length - 1;
                if (nextIndex !== currentIndex) {
                    event.preventDefault();
                    renderedButtons[Math.max(0, Math.min(renderedButtons.length - 1, nextIndex))].focus();
                }
            };
            grid.addEventListener('keydown', handleGridKeyDown);

            renderGridRef.current = () => {
                this.disposePreviews_();
                grid.textContent = '';
                renderedButtons = [];
                const filteredItems = costumeSelectionMode ? items.filter(item => item.source === 'costume') :
                    items.filter(item => matchesFilter(item, activeFilter));
                const visibleItems = searchQuery && !costumeSelectionMode ? filteredItems.filter(item => (
                    String(item.name).toLowerCase()
                        .includes(searchQuery)
                )) : filteredItems;
                if (!visibleItems.length) {
                    const empty = document.createElement('div');
                    empty.className = styles.emptyState;
                    const emptyTitle = document.createElement('strong');
                    const emptyHint = document.createElement('span');
                    if (items.length) {
                        emptyTitle.textContent = `Nothing named “${searchInput.value.trim()}”`;
                        emptyHint.textContent = 'Try another name or clear the search.';
                    } else {
                        emptyTitle.textContent = fontsOnly ? 'No fonts yet' : 'No media yet';
                        emptyHint.textContent = fontsOnly ? 'Import, drop, or paste a font file.' :
                            'Import, drop, or paste an image, video, font, or 3D model.';
                    }
                    empty.appendChild(emptyTitle);
                    empty.appendChild(emptyHint);
                    grid.appendChild(empty);
                    return;
                }
                visibleItems.forEach(item => {
                    const selected = item.value === this.getValue();
                    const multiSelected = costumeSelectionMode && item.source === 'costume' &&
                        selectedCostumeValues.has(item.value);
                    const card = document.createElement('div');
                    card.className = `${styles.mediaItem}${selected ? ` ${styles.mediaItemSelected}` : ''}${
                        multiSelected ? ` ${styles.mediaItemMultiSelected}` : ''}`;
                    const selectButton = document.createElement('button');
                    selectButton.className = styles.selectButton;
                    selectButton.type = 'button';
                    selectButton.setAttribute('aria-label', `${item.label}: ${item.name}`);
                    selectButton.setAttribute('aria-selected', String(selected));
                    selectButton.setAttribute('aria-checked', String(multiSelected));
                    selectButton.setAttribute('role', 'option');
                    selectButton.objectDrawValue_ = item.value;
                    const preview = document.createElement('span');
                    preview.className = `${styles.mediaPreview} ${styles[`preview${item.source}`] || ''}`;
                    renderPreview(item, preview);
                    const meta = document.createElement('span');
                    meta.className = styles.mediaMeta;
                    const name = document.createElement('span');
                    name.className = styles.mediaName;
                    name.textContent = item.name;
                    selectButton.objectDrawNameElement_ = name;
                    const type = document.createElement('span');
                    type.className = styles.mediaType;
                    type.textContent = item.label;
                    meta.appendChild(name);
                    meta.appendChild(type);
                    selectButton.appendChild(preview);
                    selectButton.appendChild(meta);
                    if (selected || multiSelected) {
                        const check = document.createElement('span');
                        check.className = styles.selectedCheck;
                        check.appendChild(createSvgIcon('m5 12 4 4L19 6', styles.checkIcon));
                        selectButton.appendChild(check);
                        selectButton.objectDrawSelectedCheck_ = check;
                    }
                    selectButton.addEventListener('click', () => {
                        if (costumeSelectionMode && item.source === 'costume') {
                            if (selectedCostumeValues.has(item.value)) {
                                selectedCostumeValues.delete(item.value);
                            } else {
                                selectedCostumeValues.add(item.value);
                            }
                            updateCostumeSelectionControls();
                            renderGrid();
                            const nextButton = renderedButtons.find(button => (
                                button.objectDrawValue_ === item.value
                            ));
                            if (nextButton) nextButton.focus();
                            return;
                        }
                        selectItem(item);
                        syncRenderedSelection();
                        selectButton.focus();
                    });
                    card.appendChild(selectButton);
                    if (item.deletable) {
                        const deleteButton = document.createElement('button');
                        deleteButton.className = styles.deleteButton;
                        deleteButton.type = 'button';
                        deleteButton.appendChild(createSvgIcon(
                            'M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5',
                            styles.deleteIcon
                        ));
                        const deleteLabel = document.createElement('span');
                        deleteLabel.className = styles.deleteLabel;
                        deleteLabel.textContent = 'Delete';
                        deleteButton.appendChild(deleteLabel);
                        // Deleting removes the asset from the sprite, so it takes a second, deliberate click.
                        let deleteArmed = false;
                        let disarmTimer = null;
                        const setDeleteArmed = armed => {
                            deleteArmed = armed;
                            if (disarmTimer) clearTimeout(disarmTimer);
                            disarmTimer = armed ? setTimeout(() => setDeleteArmed(false), DELETE_CONFIRM_MS) : null;
                            card.classList.toggle(styles.mediaItemConfirmDelete, armed);
                            deleteButton.title = armed ? 'Click again to delete' : `Delete ${item.name}`;
                            deleteButton.setAttribute('aria-label', armed ?
                                `Confirm delete ${item.label}: ${item.name}` :
                                `Delete ${item.label}: ${item.name}`);
                        };
                        setDeleteArmed(false);
                        deleteButton.addEventListener('blur', () => setDeleteArmed(false));
                        deleteButton.addEventListener('click', event => {
                            event.preventDefault();
                            event.stopPropagation();
                            if (!deleteArmed) {
                                setDeleteArmed(true);
                                return;
                            }
                            setDeleteArmed(false);
                            selectedCostumeValues.delete(item.value);
                            if (selected) {
                                const fallback = items.find(candidate => candidate.value !== item.value &&
                                    candidate.source === item.source) ||
                                    items.find(candidate => candidate.value !== item.value);
                                if (fallback && fontsOnly) {
                                    persistFontValue(vm, ScratchBlocks, getLiveBlock(this.sourceBlock_),
                                        pickerKind.fieldName, fallback.value);
                                } else if (fallback) {
                                    const selection = decodeDrawAsset(fallback.value, fallback.source);
                                    persistDrawAsset(
                                        vm,
                                        this.getDrawBlock_(),
                                        selection.source,
                                        selection.asset
                                    );
                                }
                            }
                            ScratchBlocks.DropDownDiv.hideWithoutAnimation();
                            deleteAsset(vm, item);
                        });
                        card.appendChild(deleteButton);
                    }
                    grid.appendChild(card);
                    renderedButtons.push(selectButton);
                });
            };

            filterOptions.forEach(filter => {
                const button = document.createElement('button');
                button.className = styles.filterButton;
                button.type = 'button';
                button.appendChild(document.createTextNode(filter.label));
                const count = document.createElement('span');
                count.className = styles.filterCount;
                count.textContent = String(items.filter(item => matchesFilter(item, filter.value)).length);
                button.appendChild(count);
                button.setAttribute('aria-pressed', String(filter.value === activeFilter));
                if (filter.value === activeFilter) {
                    button.classList.add(styles.filterButtonActive);
                    activeFilterButton = button;
                }
                button.addEventListener('click', () => {
                    activeFilter = filter.value;
                    if (activeFilterButton) {
                        activeFilterButton.classList.remove(styles.filterButtonActive);
                        activeFilterButton.setAttribute('aria-pressed', 'false');
                    }
                    activeFilterButton = button;
                    button.classList.add(styles.filterButtonActive);
                    button.setAttribute('aria-pressed', 'true');
                    renderGrid();
                    if (renderedButtons[0]) renderedButtons[0].focus();
                });
                filterChips.appendChild(button);
            });
            searchInput.addEventListener('input', () => {
                searchQuery = searchInput.value.trim().toLowerCase();
                renderGrid();
            });

            picker.addEventListener('keydown', event => {
                if (event.key === 'Escape') ScratchBlocks.DropDownDiv.hide();
            });
            picker.addEventListener('paste', event => {
                const files = getClipboardFiles(event.clipboardData);
                if (!files.length) return;
                event.preventDefault();
                event.stopPropagation();
                ScratchBlocks.DropDownDiv.hideWithoutAnimation();
                this.importFiles_(files);
            });
            let fileDragDepth = 0;
            const showDropOverlay = show => {
                picker.classList.toggle(styles.mediaPickerDragging, show);
                dropOverlay.setAttribute('aria-hidden', String(!show));
            };
            picker.addEventListener('dragenter', event => {
                if (!hasFileTransfer(event.dataTransfer)) return;
                event.preventDefault();
                fileDragDepth++;
                showDropOverlay(true);
            });
            picker.addEventListener('dragover', event => {
                if (!hasFileTransfer(event.dataTransfer)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'copy';
                fileDragDepth = Math.max(1, fileDragDepth);
                showDropOverlay(true);
            });
            picker.addEventListener('dragleave', () => {
                if (fileDragDepth === 0) return;
                fileDragDepth = Math.max(0, fileDragDepth - 1);
                if (fileDragDepth === 0) showDropOverlay(false);
            });
            picker.addEventListener('drop', event => {
                const files = Array.from((event.dataTransfer && event.dataTransfer.files) || []);
                if (!hasFileTransfer(event.dataTransfer) && !files.length) return;
                event.preventDefault();
                event.stopPropagation();
                fileDragDepth = 0;
                showDropOverlay(false);
                if (!files.length) return;
                ScratchBlocks.DropDownDiv.hideWithoutAnimation();
                this.importFiles_(files);
            });
            updateCostumeSelectionControls();
            renderGrid();

            ScratchBlocks.DropDownDiv.setColour('var(--ui-modal-background)', 'var(--ui-black-transparent)');
            ScratchBlocks.DropDownDiv.setCategory(this.sourceBlock_.getCategory());
            ScratchBlocks.DropDownDiv.setBoundsElement(boundsElement);
            ScratchBlocks.DropDownDiv.showPositionedByBlock(this, this.sourceBlock_, this.onHide.bind(this));
            this.outsideCloseListener_ = event => {
                if (!picker.contains(event.target)) ScratchBlocks.DropDownDiv.hide();
            };
            document.addEventListener('pointerdown', this.outsideCloseListener_, true);

            const selectedButton = renderedButtons.find(button => button.getAttribute('aria-selected') === 'true');
            (selectedButton || renderedButtons[0] || importButton).focus();
            if (!this.disableColourChange_ && this.box_) {
                this.box_.setAttribute('fill', this.sourceBlock_.getColourQuaternary());
            }
        }
    }
    return MediaField;
};

/**
 * Define a reporter-accepting menu block (`<extensionId>_menu_<menu>`, field `<menu>`) whose dropdown is the draw
 * block's media picker showing only fonts. The field stores the font value, as a plain font menu does.
 * @param {object} ScratchBlocks scratch-blocks.
 * @param {object} vm VM.
 * @param {object} options {menu, extensionId = 'objects', colours = [primary, secondary, tertiary]}.
 */
const defineFontMenuBlock = (ScratchBlocks, vm, options = {}) => {
    if (!ScratchBlocks || !ScratchBlocks.Blocks || !ScratchBlocks.FieldDropdown || !options.menu) return;
    const menu = String(options.menu);
    const extensionId = options.extensionId || 'objects';
    const colours = options.colours || [PRIMARY, SECONDARY, TERTIARY];
    const fontOptions = () => getTextFontOptions(vm).map(font => [font.name, font.value]);
    const FontField = createMediaField(ScratchBlocks, vm, fontOptions, value => value,
        {kind: 'font', fieldName: menu});
    ScratchBlocks.Blocks[`${extensionId}_menu_${menu}`] = {
        init: function () {
            this.appendDummyInput().appendField(new FontField(), menu);
            this.setInputsInline(true);
            this.setOutput(true, 'String');
            this.setColour(colours[0], colours[1], colours[2]);
            this.setOutputShape(ScratchBlocks.OUTPUT_SHAPE_ROUND);
        }
    };
};

const makeObjectRowsRenderer = ScratchBlocks => function (iconWidth) {
    // This is the ScratchBlocks vertical renderer's row measurement specialized for one multi-row command block.
    // eslint-disable-next-line no-invalid-this
    const block = this;
    const inputRows = [];
    inputRows.rightEdge = 0;
    inputRows.bottomEdge = 0;
    let previousRow;

    for (const input of block.inputList) {
        if (!input.isVisible()) continue;
        let row;
        if (!inputRows.length || input.objectStartRow_) {
            row = block.createRowForInput_(input);
            inputRows.push(row);
        } else {
            row = inputRows[inputRows.length - 1];
        }
        row.push(input);
        input.renderHeight = block.computeInputHeight_(input, row, previousRow);
        input.renderWidth = block.computeInputWidth_(input);

        if (input.connection) {
            const linkedBlock = input.connection.targetBlock();
            let paddedHeight;
            let paddedWidth = 0;
            if (linkedBlock) {
                const bounds = linkedBlock.getHeightWidth();
                paddedHeight = bounds.height;
                paddedWidth = bounds.width;
            } else {
                paddedHeight = ScratchBlocks.BlockSvg.INPUT_SHAPE_HEIGHT;
            }
            if (input.connection.type === ScratchBlocks.INPUT_VALUE) {
                paddedHeight += 2 * ScratchBlocks.BlockSvg.INLINE_PADDING_Y;
            }
            input.renderHeight = Math.max(input.renderHeight, paddedHeight);
            input.renderWidth = Math.max(input.renderWidth, paddedWidth);
        }

        row.height = Math.max(row.height, input.renderHeight);
        input.fieldWidth = 0;
        let previousFieldEditable = false;
        for (let index = 0; index < input.fieldRow.length; index++) {
            const field = input.fieldRow[index];
            if (index !== 0) input.fieldWidth += ScratchBlocks.BlockSvg.SEP_SPACE_X;
            const fieldSize = field.getSize();
            field.renderWidth = fieldSize.width;
            field.renderSep = previousFieldEditable && field.EDITABLE ? ScratchBlocks.BlockSvg.SEP_SPACE_X : 0;
            input.fieldWidth += field.renderWidth + field.renderSep;
            row.height = Math.max(row.height, fieldSize.height);
            previousFieldEditable = field.EDITABLE;
        }
        previousRow = row;
    }

    for (let rowIndex = 0; rowIndex < inputRows.length; rowIndex++) {
        const row = inputRows[rowIndex];
        let cursorX = row.paddingStart + (rowIndex === 0 ? (block.RTL ? -iconWidth : iconWidth) : 0);
        for (const input of row) {
            cursorX += input.fieldWidth;
            if (input.type === ScratchBlocks.INPUT_VALUE) {
                if (block.previousConnection) {
                    cursorX = Math.max(cursorX, ScratchBlocks.BlockSvg.INPUT_AND_FIELD_MIN_X);
                }
                cursorX += input.renderWidth + ScratchBlocks.BlockSvg.SEP_SPACE_X;
            }
        }
        cursorX -= ScratchBlocks.BlockSvg.SEP_SPACE_X;
        inputRows.rightEdge = Math.max(inputRows.rightEdge, cursorX + row.paddingEnd);
        inputRows.bottomEdge += row.height;
    }

    inputRows.statementEdge = ScratchBlocks.BlockSvg.STATEMENT_INPUT_EDGE_WIDTH;
    inputRows.rightEdge = block.computeRightEdge_(inputRows.rightEdge, false);
    inputRows.hasValue = false;
    inputRows.hasStatement = false;
    inputRows.hasDummy = false;
    return inputRows;
};

const makeObjectRightEdgeRenderer = ScratchBlocks => function (steps, inputRows, iconWidth) {
    // eslint-disable-next-line no-invalid-this
    const block = this;
    let cursorY = 0;
    for (let rowIndex = 0; rowIndex < inputRows.length; rowIndex++) {
        const row = inputRows[rowIndex];
        let cursorX = row.paddingStart + (rowIndex === 0 ? (block.RTL ? -iconWidth : iconWidth) : 0);
        for (const input of row) {
            const fieldY = cursorY + (row.height / 2);
            const fieldX = ScratchBlocks.BlockSvg.getAlignedCursor_(cursorX, input, inputRows.rightEdge);
            cursorX = block.renderFields_(input.fieldRow, fieldX, fieldY);
            if (input.type === ScratchBlocks.INPUT_VALUE) {
                if (block.previousConnection) {
                    cursorX = Math.max(cursorX, ScratchBlocks.BlockSvg.INPUT_AND_FIELD_MIN_X);
                }
                const connectionX = block.RTL ? -cursorX : cursorX;
                const connectionY = cursorY + (row.height / 2);
                input.connection.setOffsetInBlock(connectionX, connectionY);
                block.renderInputShape_(input, cursorX, connectionY);
                cursorX += input.renderWidth + ScratchBlocks.BlockSvg.SEP_SPACE_X;
            }
        }
        cursorY += row.height;
    }

    block.width = Math.max(block.width, inputRows.rightEdge);
    steps.push('H', inputRows.rightEdge - ScratchBlocks.BlockSvg.CORNER_RADIUS);
    steps.push(ScratchBlocks.BlockSvg.TOP_RIGHT_CORNER);
    steps.push('v', cursorY - (2 * ScratchBlocks.BlockSvg.CORNER_RADIUS));
    return cursorY;
};

// Inputs of the draw block that begin a new row: one row per vector, size, dimensions and time range.
const DRAW_ROW_STARTS = ['PX', 'RX', 'SX', 'SIZE', 'WIDTH', 'T1'];
const DRAW_TRANSFORM_INPUTS = ['PX', 'PY', 'PZ', 'RX', 'RY', 'RZ', 'SX', 'SY', 'SZ', 'SIZE', 'WIDTH', 'HEIGHT'];

/**
 * Lay a command block out in several rows, starting a row at each named input.
 * @param {object} ScratchBlocks scratch-blocks.
 * @param {object} block Block being initialised.
 * @param {string[]} rowStarts Names of the inputs that begin a row.
 * @returns {object} The block.
 */
const useObjectRows = (ScratchBlocks, block, rowStarts) => {
    for (const name of rowStarts) {
        const input = block.getInput(name);
        if (input) input.objectStartRow_ = true;
    }
    block.renderCompute_ = makeObjectRowsRenderer(ScratchBlocks);
    block.renderDrawRight_ = makeObjectRightEdgeRenderer(ScratchBlocks);
    return block;
};

const installObjectBlockDefinitions = (ScratchBlocks, vm, locale) => {
    const translate = (english, japanese) => localize(resolveLocale(locale, vm), english, japanese);
    // Saved projects use looks_* lighting opcodes. Keep those IDs while presenting the blocks as Objects.
    const objectStatement = (message0, args0) => ({
        message0,
        args0,
        inputsInline: true,
        category: translate('Objects', 'レイヤー'),
        colour: PRIMARY,
        colourSecondary: SECONDARY,
        colourTertiary: TERTIARY,
        extensions: ['shape_statement']
    });

    ScratchBlocks.Blocks.looks_clearlight = {
        init: function () {
            this.jsonInit(objectStatement('clear light', []));
        }
    };

    ScratchBlocks.Blocks.looks_addpointlight = {
        init: function () {
            this.jsonInit(objectStatement(
                'add point light x: %1 y: %2 z: %3 radius: %4 color: %5 intensity: %6 shadow: %7',
                [
                    {type: 'input_value', name: 'X'},
                    {type: 'input_value', name: 'Y'},
                    {type: 'input_value', name: 'Z'},
                    {type: 'input_value', name: 'RADIUS'},
                    {type: 'input_value', name: 'COLOR'},
                    {type: 'input_value', name: 'INTENSITY'},
                    {type: 'input_value', name: 'SHADOW'}
                ]
            ));
        }
    };

    ScratchBlocks.Blocks.looks_addlight = {
        init: function () {
            this.jsonInit(objectStatement(
                'add light x: %1 y: %2 z: %3 radius: %4 color: %5 intensity: %6 angle: %7 shadow: %8',
                [
                    {type: 'input_value', name: 'X'},
                    {type: 'input_value', name: 'Y'},
                    {type: 'input_value', name: 'Z'},
                    {type: 'input_value', name: 'RADIUS'},
                    {type: 'input_value', name: 'COLOR'},
                    {type: 'input_value', name: 'INTENSITY'},
                    {type: 'input_value', name: 'ANGLE'},
                    {type: 'input_value', name: 'SHADOW'}
                ]
            ));
        }
    };

    ScratchBlocks.Blocks[DRAW_MEDIA_MENU] = {
        init: function () {
            const assetOptions = function () {
                // ScratchBlocks binds dropdown callbacks to the field instance.
                // eslint-disable-next-line no-invalid-this
                return getAssetOptions(vm);
            };
            const assetValidator = function (value) {
                // ScratchBlocks binds dropdown callbacks to the field instance.
                // eslint-disable-next-line no-invalid-this
                const menu = getFieldSourceBlock(this);
                const block = getDrawBlock(menu);
                const drawBlock = block && block !== menu ? block : null;
                if (value === IMPORT_VALUE) {
                    if (drawBlock) openImportPicker(vm, drawBlock, ScratchBlocks);
                    return (menu && menu.getFieldValue('ASSET')) || IMPORT_VALUE;
                }
                if (drawBlock && typeof drawBlock.updateDrawSelection_ === 'function') {
                    drawBlock.updateDrawSelection_(value);
                }
                return value;
            };
            const MediaField = createMediaField(ScratchBlocks, vm, assetOptions, assetValidator);
            this.appendDummyInput().appendField(new MediaField(), 'ASSET');
            this.setColour(PRIMARY, SECONDARY, TERTIARY);
            this.setOutput(true, 'String');
            this.setOutputShape(ScratchBlocks.OUTPUT_SHAPE_ROUND);
        }
    };

    ScratchBlocks.Blocks.objects_draw = {
        init: function () {
            const videoModeValidator = function (value) {
                // ScratchBlocks binds dropdown callbacks to the field instance.
                // eslint-disable-next-line no-invalid-this
                const block = getFieldSourceBlock(this);
                const mode = normalizeVideoMode(value);
                if (block) {
                    block.objectDrawVideoMode_ = mode;
                    block.syncDrawOptionalInputs_();
                }
                return mode;
            };
            const SourceField = ScratchBlocks.FieldLabelSerializable || ScratchBlocks.FieldLabel;
            this.appendDummyInput('DRAW')
                .appendField(translate('layer', 'レイヤー'));
            this.appendValueInput('ASSET');
            this.appendDummyInput('VIDEO_MODE_INPUT')
                .appendField(new ScratchBlocks.FieldDropdown([
                    ['sequence', 'sequence'],
                    ['video', 'video']
                ], videoModeValidator), 'VIDEO_MODE');
            this.appendDummyInput('LEGACY_SOURCE')
                .appendField(new SourceField('costume'), 'SOURCE');
            this.getInput('LEGACY_SOURCE').setVisible(false);
            this.appendValueInput('TEXT').appendField('text:');
            this.appendValueInput('ITALIC').appendField('italic:');
            this.appendValueInput('COLOR').appendField('color:');
            this.appendValueInput('FRAME').appendField('frame:');
            this.appendValueInput('SPEED').appendField('speed:');
            this.appendValueInput('VOLUME').appendField('volume:');
            this.appendValueInput('PX').appendField('position x:');
            this.appendValueInput('PY').appendField('y:');
            this.appendValueInput('PZ').appendField('z:');
            this.appendValueInput('RX').appendField('rotation x:');
            this.appendValueInput('RY').appendField('y:');
            this.appendValueInput('RZ').appendField('z:');
            this.appendValueInput('SX').appendField('scale x:');
            this.appendValueInput('SY').appendField('y:');
            this.appendValueInput('SZ').appendField('z:');
            this.appendValueInput('SIZE').appendField('size:');
            this.appendValueInput('WIDTH').appendField('width:');
            this.appendValueInput('HEIGHT').appendField('height:');
            this.appendValueInput('T1').appendField('time:');
            this.appendValueInput('T2').appendField('~');
            this.setInputsInline(true);
            this.setColour(PRIMARY, SECONDARY, TERTIARY);
            this.setPreviousStatement(true);
            this.setNextStatement(true);
            this.setOutputShape(ScratchBlocks.OUTPUT_SHAPE_SQUARE);
            useObjectRows(ScratchBlocks, this, DRAW_ROW_STARTS);
            this.setOnChange(function () {
                // ScratchBlocks binds onchange handlers to the block instance.
                // eslint-disable-next-line no-invalid-this
                const block = this;
                block.syncDrawOptionalInputs_();
                const menu = block.getDrawMediaMenu_();
                const value = menu && menu.getFieldValue('ASSET');
                if (value && value !== IMPORT_VALUE) {
                    const selection = decodeDrawAsset(
                        value,
                        block.getFieldValue('SOURCE') || block.objectDrawSource_ || 'costume'
                    );
                    const normalized = encodeDrawAsset(selection.source, selection.asset);
                    if (value !== normalized) menu.getField('ASSET').setValue(normalized);
                    // Loading, undo and removing a reporter change the menu without its validator.
                    if (selection.source !== block.objectDrawSource_ || selection.asset !== block.objectDrawAsset_) {
                        block.updateDrawSelection_(normalized);
                    }
                }
            });
            this.objectDrawSource_ = this.getFieldValue('SOURCE') || 'costume';
            this.objectDrawVideoMode_ = normalizeVideoMode(this.getFieldValue('VIDEO_MODE'));
            this.updateDrawSelection_(IMPORT_VALUE);
        },
        getDrawMediaBlock_: function () {
            const input = this.getInput('ASSET');
            return (input && input.connection && input.connection.targetBlock()) || null;
        },
        getDrawMediaMenu_: function () {
            const media = this.getDrawMediaBlock_();
            return media && media.isShadow() && media.type === DRAW_MEDIA_MENU ? media : null;
        },
        // A reporter in the media input can name any kind of media, so every media option stays visible.
        usesDrawMediaReporter_: function () {
            const media = this.getDrawMediaBlock_();
            return Boolean(media && !media.isShadow());
        },
        getDrawAssetValue_: function () {
            const menu = this.getDrawMediaMenu_();
            if (menu) return menu.getFieldValue('ASSET');
            return encodeDrawAsset(this.objectDrawSource_ || 'costume', this.objectDrawAsset_ || '');
        },
        updateDrawSelection_: function (requestedValue) {
            const oldMutation = this.objectDrawSource_ && ScratchBlocks.Events.isEnabled() ?
                ScratchBlocks.Xml.domToText(this.mutationToDom()) : null;
            const selection = decodeDrawAsset(
                requestedValue === IMPORT_VALUE ? '' : requestedValue,
                this.getFieldValue('SOURCE') || this.objectDrawSource_ || 'costume'
            );
            this.objectDrawSource_ = selection.source;
            this.objectDrawAsset_ = selection.asset;
            const sourceField = this.getField('SOURCE');
            if (sourceField) sourceField.setValue(selection.source);
            this.syncDrawOptionalInputs_();
            if (oldMutation !== null && !this.objectRestoringDrawMutation_) {
                const newMutation = ScratchBlocks.Xml.domToText(this.mutationToDom());
                if (oldMutation !== newMutation) {
                    ScratchBlocks.Events.fire(new ScratchBlocks.Events.Change(
                        this, 'mutation', null, oldMutation, newMutation
                    ));
                }
            }
        },
        setDrawAsset_: function (source, asset) {
            this.updateDrawSelection_(encodeDrawAsset(source, asset));
            const menu = this.getDrawMediaMenu_();
            const assetField = menu && menu.getField('ASSET');
            if (assetField) {
                assetField.setValue(encodeDrawAsset(source, asset));
                if (typeof assetField.refreshDisplay_ === 'function') assetField.refreshDisplay_();
            }
            if (this.rendered) this.render();
        },
        syncDrawOptionalInputs_: function () {
            let visibilityChanged = false;
            const syncVisibility = (inputName, visible) => {
                const input = this.getInput(inputName);
                if (!input) return;
                if (input.isVisible() !== visible) visibilityChanged = true;
                const renderList = input.setVisible(visible);
                if (!visible && input.connection) {
                    input.connection.hideAll();
                    const childBlock = input.connection.targetBlock();
                    if (childBlock && childBlock.getSvgRoot()) {
                        childBlock.getSvgRoot().style.display = 'none';
                        childBlock.rendered = false;
                    }
                } else if (visible && this.rendered) {
                    for (const block of renderList) block.render();
                }
            };
            const videoMode = normalizeVideoMode(
                this.getFieldValue('VIDEO_MODE') || this.objectDrawVideoMode_
            );
            this.objectDrawVideoMode_ = videoMode;
            const visibility = this.usesDrawMediaReporter_() ? {
                frame: true,
                speed: true,
                text: true,
                transform: true,
                videoMode: true,
                volume: true
            } : getDrawInputVisibility(
                vm,
                this.objectDrawSource_,
                this.objectDrawAsset_,
                videoMode
            );
            syncVisibility('TEXT', visibility.text);
            syncVisibility('ITALIC', visibility.text);
            syncVisibility('COLOR', visibility.text);
            syncVisibility('VIDEO_MODE_INPUT', visibility.videoMode);
            syncVisibility('FRAME', visibility.frame);
            syncVisibility('SPEED', visibility.speed);
            syncVisibility('VOLUME', visibility.volume);
            DRAW_TRANSFORM_INPUTS.forEach(inputName => syncVisibility(inputName, visibility.transform));
            // Connecting or removing a media reporter is rendered before this change handler runs.
            if (visibilityChanged && this.rendered) this.render();
        },
        mutationToDom: function () {
            const mutation = document.createElement('mutation');
            const menu = this.getDrawMediaMenu_();
            const fieldSelection = decodeDrawAsset(
                menu ? menu.getFieldValue('ASSET') : '',
                this.objectDrawSource_ || this.getFieldValue('SOURCE') || 'costume'
            );
            const selection = {
                asset: typeof this.objectDrawAsset_ === 'string' ? this.objectDrawAsset_ : fieldSelection.asset,
                source: this.objectDrawSource_ || fieldSelection.source
            };
            mutation.setAttribute('source', selection.source);
            mutation.setAttribute('asset', selection.asset);
            mutation.setAttribute('video-mode', normalizeVideoMode(
                this.getFieldValue('VIDEO_MODE') || this.objectDrawVideoMode_
            ));
            return mutation;
        },
        domToMutation: function (mutation) {
            const source = mutation.getAttribute('source') || 'costume';
            const asset = mutation.getAttribute('asset');
            const videoMode = mutation.getAttribute('video-mode');
            this.objectRestoringDrawMutation_ = true;
            this.objectDrawSource_ = source;
            if (videoMode !== null) this.objectDrawVideoMode_ = normalizeVideoMode(videoMode);
            const sourceField = this.getField('SOURCE');
            if (sourceField) sourceField.setValue(source);
            if (asset === null) {
                // Older projects only stored the source. Fields are restored after
                // the mutation, so do not let the temporary default ASSET value
                // change a text block back into a costume block here.
                this.syncDrawOptionalInputs_();
            } else {
                this.updateDrawSelection_(encodeDrawAsset(source, asset));
            }
            this.objectRestoringDrawMutation_ = false;
        }
    };

    ScratchBlocks.Blocks.objects_shape = {
        init: function () {
            const shapeOptions = SHAPE_TYPES.map(shape => [shape, shape]);
            this.appendDummyInput('SHAPE_INPUT')
                .appendField(translate('shape', '形状'))
                .appendField(
                    new ScratchBlocks.FieldDropdown(shapeOptions, value => normalizeShapeType(value)),
                    'SHAPE'
                );
            this.appendValueInput('N').appendField('n:');
            this.appendValueInput('RATIO').appendField('ratio:');
            this.appendValueInput('PX').appendField('position x:');
            this.appendValueInput('PY').appendField('y:');
            this.appendValueInput('PZ').appendField('z:');
            this.appendValueInput('RX').appendField('rotation x:');
            this.appendValueInput('RY').appendField('y:');
            this.appendValueInput('RZ').appendField('z:');
            this.appendValueInput('SX').appendField('scale x:');
            this.appendValueInput('SY').appendField('y:');
            this.appendValueInput('SZ').appendField('z:');
            this.appendValueInput('INNER').appendField('radius:');
            this.appendValueInput('OUTER');
            this.appendValueInput('WIDTH').appendField('width:');
            this.appendValueInput('HEIGHT').appendField('height:');
            this.appendValueInput('T1').appendField('time:');
            this.appendValueInput('T2').appendField('~');
            this.appendValueInput('COLOR').appendField('color:');
            this.appendValueInput('OPACITY')
                .appendField('opacity:')
                .appendField('%');
            this.setInputsInline(true);
            this.setColour(PRIMARY, SECONDARY, TERTIARY);
            this.setPreviousStatement(true);
            this.setNextStatement(true);
            this.setOutputShape(ScratchBlocks.OUTPUT_SHAPE_SQUARE);
            this.setOnChange(function () {
                // ScratchBlocks binds onchange handlers to the block instance.
                // eslint-disable-next-line no-invalid-this
                const block = this;
                const field = block.getField('SHAPE');
                if (field) {
                    const value = normalizeShapeType(block.getFieldValue('SHAPE'));
                    if (value !== block.getFieldValue('SHAPE')) field.setValue(value);
                }
                block.syncShapeOptionalInputs_();
            });
            this.syncShapeOptionalInputs_();
        },
        syncShapeOptionalInputs_: function () {
            const input = this.getInput('RATIO');
            if (!input) return;
            const shape = normalizeShapeType(this.getFieldValue('SHAPE'));
            const visible = shape === 'star' || shape === 'curved star' || shape === 'flower';
            const renderList = input.setVisible(visible);
            if (!visible && input.connection) {
                input.connection.hideAll();
                const childBlock = input.connection.targetBlock();
                if (childBlock && childBlock.getSvgRoot()) {
                    childBlock.getSvgRoot().style.display = 'none';
                    childBlock.rendered = false;
                }
            } else if (visible && this.rendered && renderList) {
                for (const block of renderList) block.render();
            }
        }
    };

    /* eslint-disable no-invalid-this */
    const installProceduralShapeBlock = (opcode, setup) => {
        ScratchBlocks.Blocks[opcode] = {
            init: function () {
                setup.call(this);
                this.setInputsInline(true);
                this.setColour(PRIMARY, SECONDARY, TERTIARY);
                this.setPreviousStatement(true);
                this.setNextStatement(true);
                this.setOutputShape(ScratchBlocks.OUTPUT_SHAPE_SQUARE);
            }
        };
    };

    const addTransformInputs = block => {
        block.appendValueInput('PX').appendField('position x:');
        block.appendValueInput('PY').appendField('y:');
        block.appendValueInput('PZ').appendField('z:');
        block.appendValueInput('RX').appendField('rotation x:');
        block.appendValueInput('RY').appendField('y:');
        block.appendValueInput('RZ').appendField('z:');
        block.appendValueInput('SX').appendField('scale x:');
        block.appendValueInput('SY').appendField('y:');
        block.appendValueInput('SZ').appendField('z:');
    };

    const addShapeAppearanceInputs = block => {
        block.appendValueInput('T1').appendField('time:');
        block.appendValueInput('T2').appendField('~');
        block.appendValueInput('COLOR').appendField('color:');
        block.appendValueInput('OPACITY')
            .appendField('opacity:')
            .appendField('%');
    };

    installProceduralShapeBlock('objects_arc', function () {
        this.appendDummyInput('ARC_INPUT').appendField(translate('arc', '円弧'));
        addTransformInputs(this);
        this.appendValueInput('INNER').appendField('radius:');
        this.appendValueInput('OUTER');
        this.appendValueInput('START').appendField('angle:');
        this.appendValueInput('END');
        this.appendValueInput('WIDTH').appendField('width:');
        this.appendValueInput('HEIGHT').appendField('height:');
        addShapeAppearanceInputs(this);
    });

    installProceduralShapeBlock('objects_circularSegment', function () {
        this.appendDummyInput('SEGMENT_INPUT').appendField(translate('circular segment', '弓形'));
        addTransformInputs(this);
        this.appendValueInput('OUTER').appendField('size:');
        this.appendValueInput('START').appendField('angle:');
        this.appendValueInput('END');
        this.appendValueInput('WIDTH').appendField('width:');
        this.appendValueInput('HEIGHT').appendField('height:');
        addShapeAppearanceInputs(this);
    });

    installProceduralShapeBlock('objects_line', function () {
        this.appendDummyInput('LINE_INPUT').appendField('line');
        this.appendValueInput('P1X').appendField('position1 x:');
        this.appendValueInput('P1Y').appendField('y:');
        this.appendValueInput('P1Z').appendField('z:');
        this.appendValueInput('P2X').appendField('position2 x:');
        this.appendValueInput('P2Y').appendField('y:');
        this.appendValueInput('P2Z').appendField('z:');
        this.appendValueInput('THICKNESS').appendField('thickness:');
        addShapeAppearanceInputs(this);
    });
    /* eslint-enable no-invalid-this */

    ScratchBlocks.Blocks.objects_grouping = {
        init: function () {
            this.jsonInit({
                message0: translate('grouping', 'グループ化'),
                message1: '%1',
                args1: [{type: 'input_statement', name: 'SUBSTACK'}],
                category: translate('Objects', 'レイヤー'),
                colour: PRIMARY,
                colourSecondary: SECONDARY,
                colourTertiary: TERTIARY,
                extensions: ['shape_statement']
            });
        }
    };

    ScratchBlocks.Blocks.objects_scene = {
        init: function () {
            this.jsonInit({
                message0: translate('scene', 'シーン'),
                message1: '%1',
                args1: [{type: 'input_statement', name: 'SUBSTACK'}],
                category: translate('Objects', 'レイヤー'),
                colour: PRIMARY,
                colourSecondary: SECONDARY,
                colourTertiary: TERTIARY,
                extensions: ['shape_statement']
            });
        }
    };

    installObjectCompositionBlockDefinitions(ScratchBlocks, resolveLocale(locale, vm));
};

export {
    DRAW_ROW_STARTS,
    useObjectRows,
    DRAW_MEDIA_MENU,
    getDrawAssetValue,
    getDrawBlock,
    getFieldSourceBlock,
    getLiveBlock,
    IMPORT_VALUE,
    createMediaField,
    defineFontMenuBlock,
    drawSelectionUsesFrame,
    getDrawInputVisibility,
    getAssetItems,
    getAssetOptions,
    getFontItems,
    getTextFontOptions,
    modelHasFrames,
    normalizeVideoMode,
    deleteAsset,
    openImportPicker,
    persistDrawAsset
};
export default installObjectBlockDefinitions;
