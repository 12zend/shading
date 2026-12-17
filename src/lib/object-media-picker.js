import {
    COSTUME_GROUP_SOURCE,
    PRIMARY,
    SECONDARY,
    SOUND_SOURCE,
    TERTIARY,
    decodeDrawAsset
} from '../../scratch-vm/src/lib/object-blocks';
import log from './log';
import {
    FONT_IMPORT_ACCEPT,
    chooseFiles,
    deleteAsset,
    getAssetItems,
    getClipboardFiles,
    getDrawBlock,
    getFontItems,
    getLiveBlock,
    getTextFontOptions,
    hasFileTransfer,
    importFontFiles,
    matchesFilter,
    openImportPicker,
    persistDrawAsset,
    persistFontValue
} from './object-media';

import styles from './object-media-picker.css';

// The dropdown of the draw block's media input, and of font menus: a grid of media with filters, search, import by
// button, drop or paste, deletion, and grouping of costumes into a sequence. Dropdowns of ScratchBlocks live outside
// React, so it builds its DOM by hand: MediaPicker is the content of one open dropdown, and the field owns it.

// Searching only earns its space once the grid no longer fits at a glance.
const SEARCH_THRESHOLD = 8;
const DELETE_CONFIRM_MS = 3000;

const ICONS = {
    check: 'm5 12 4 4L19 6',
    close: 'M6 6l12 12M18 6 6 18',
    delete: 'M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5',
    image: 'M4 5h16v14H4zM4 15l4-4 3 3 2-2 7 7M16 9h.01',
    import: 'M12 3v12m0-12 4 4m-4-4-4 4M5 14v5h14v-5',
    search: 'm20 20-4.2-4.2M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Z',
    sound: 'M4 9v6h4l5 4V5L8 9H4zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12'
};

const FILTERS = [
    {label: 'All', value: 'all'},
    {label: 'Images', value: 'costume'},
    {label: 'Videos', value: 'video'},
    {label: 'Fonts', value: 'text'},
    {label: '3D', value: 'model'},
    {label: 'Sounds', value: SOUND_SOURCE}
];

const DRAW_TEXTS = {
    closeLabel: 'Close media picker',
    emptyHint: 'Import, drop, or paste an image, video, font, or 3D model.',
    emptyTitle: 'No media yet',
    heading: 'Choose media',
    helper: 'Import, drop, or paste files, then select media or make a costume sequence.',
    label: 'Choose media for draw'
};
const FONT_TEXTS = {
    closeLabel: 'Close font picker',
    emptyHint: 'Import, drop, or paste a font file.',
    emptyTitle: 'No fonts yet',
    heading: 'Choose font',
    helper: 'Import, drop, or paste font files, then select a font.',
    label: 'Choose a font'
};

const MEDIA_FIELD_ICON = `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="white" stroke-width="1.5">' +
    '<rect x="1.75" y="1.75" width="5" height="5" rx="1"/><rect x="9.25" y="1.75" width="5" height="5" rx="1"/>' +
    '<rect x="1.75" y="9.25" width="5" height="5" rx="1"/><rect x="9.25" y="9.25" width="5" height="5" rx="1"/>' +
    '</svg>'
)}`;

const createSvgIcon = (path, className) => {
    const namespace = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(namespace, 'svg');
    const attributes = {
        'aria-hidden': 'true',
        'class': className,
        'fill': 'none',
        'viewBox': '0 0 24 24',
        'stroke': 'currentColor',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'stroke-width': '2'
    };
    for (const name of Object.keys(attributes)) svg.setAttribute(name, attributes[name]);
    const shape = document.createElementNS(namespace, 'path');
    shape.setAttribute('d', path);
    svg.appendChild(shape);
    return svg;
};

/**
 * @param {string} tagName Tag name.
 * @param {string} className Class name.
 * @param {object} [options] Options.
 * @param {object} [options.attributes] Attributes by name.
 * @param {string} [options.text] Text content.
 * @param {Array<Node>} [options.children] Child nodes.
 * @returns {HTMLElement} The element.
 */
const createElement = (tagName, className, {attributes = {}, children = [], text} = {}) => {
    const element = document.createElement(tagName);
    element.className = className;
    for (const name of Object.keys(attributes)) element.setAttribute(name, attributes[name]);
    if (typeof text !== 'undefined') element.textContent = text;
    for (const child of children) element.appendChild(child);
    return element;
};

const createButton = (className, onClick, options) => {
    const button = createElement('button', className, options);
    button.type = 'button';
    button.addEventListener('click', onClick);
    return button;
};

class MediaPicker {
    /**
     * @param {object} field The media field the picker belongs to.
     * @param {object} vm VM.
     * @param {object} options Options.
     * @param {boolean} options.fontsOnly List only fonts.
     * @param {Function} options.close Hides the dropdown. Pass true to skip its animation.
     * @param {Function} options.replaceValue Stores the value of an item in the block, when its media was deleted.
     */
    constructor (field, vm, {close, fontsOnly, replaceValue}) {
        this.field = field;
        this.vm = vm;
        this.manager = vm.runtime && vm.runtime.movieAssetManager;
        this.fontsOnly = fontsOnly;
        this.texts = fontsOnly ? FONT_TEXTS : DRAW_TEXTS;
        this.close = close;
        this.replaceValue = replaceValue;
        this.items = fontsOnly ? getFontItems(vm) : getAssetItems(vm);
        this.filter = 'all';
        this.query = '';
        // Costumes picked for a new costume group, while the grid is in that mode.
        this.groupingCostumes = false;
        this.groupedCostumes = new Set();
        // The select button of every card in the grid, with its item.
        this.cards = [];
        this.previewRenderers = [];
        this.previewVersion = 0;
        this.element = this.createPicker();
        this.updateGroupingBar();
        this.renderGrid();
    }

    createPicker () {
        this.grid = createElement('div', styles.mediaGrid, {
            attributes: {'aria-label': 'Available media', 'role': 'listbox'}
        });
        this.grid.addEventListener('keydown', event => this.handleGridKeyDown(event));
        this.filterBar = this.createFilterBar();
        const children = [
            this.createHeader(),
            createElement('div', styles.browserView, {
                attributes: {'aria-label': 'Media browser'},
                children: [this.filterBar, this.createGroupingBar(), this.grid]
            }),
            this.createDropOverlay()
        ];
        const block = this.field.getDrawBlock_();
        if (block && block.objectDrawImportError_) {
            children.splice(1, 0, createElement('div', styles.importError, {
                text: `Import failed: ${block.objectDrawImportError_}`
            }));
        }
        const picker = createElement('section', styles.mediaPicker, {
            attributes: {'aria-label': this.texts.label},
            children
        });
        picker.addEventListener('keydown', event => {
            if (event.key === 'Escape') this.close();
        });
        this.listenForFiles(picker);
        return picker;
    }

    createHeader () {
        this.importButton = createButton(styles.importButton, () => {
            this.close(true);
            this.field.importFiles_();
        }, {children: [createSvgIcon(ICONS.import, styles.buttonIcon), document.createTextNode('Import')]});
        const closeButton = createButton(styles.closeButton, () => this.close(), {
            attributes: {'aria-label': this.texts.closeLabel},
            children: [createSvgIcon(ICONS.close, styles.closeIcon)]
        });
        closeButton.title = 'Close';
        return createElement('div', styles.mediaHeader, {children: [
            createElement('div', '', {children: [
                createElement('h2', styles.mediaHeading, {text: this.texts.heading}),
                createElement('p', styles.mediaHelper, {text: this.texts.helper})
            ]}),
            createElement('div', styles.mediaActions, {children: [this.importButton, closeButton]})
        ]});
    }

    createFilterBar () {
        // A font picker has only one kind of media, so it has no filter chips.
        const filters = this.fontsOnly ? [] :
            FILTERS.filter(filter => this.items.some(item => matchesFilter(item, filter.value)));
        this.filterButtons = filters.map(filter => this.createFilterButton(filter));

        this.searchInput = createElement('input', styles.searchInput, {
            attributes: {'aria-label': 'Search media by name'}
        });
        this.searchInput.type = 'search';
        this.searchInput.placeholder = 'Search';
        this.searchInput.addEventListener('input', () => {
            this.query = this.searchInput.value.trim().toLowerCase();
            this.renderGrid();
        });
        const searchField = createElement('label', styles.searchField, {
            children: [createSvgIcon(ICONS.search, styles.searchIcon), this.searchInput]
        });
        searchField.hidden = this.items.length <= SEARCH_THRESHOLD;

        return createElement('div', styles.filterBar, {children: [
            createElement('div', styles.filterChips, {
                attributes: {'aria-label': 'Filter media', 'role': 'group'},
                children: this.filterButtons
            }),
            searchField
        ]});
    }

    createFilterButton (filter) {
        const count = this.items.filter(item => matchesFilter(item, filter.value)).length;
        const button = createButton(styles.filterButton, () => {
            this.filter = filter.value;
            for (const other of this.filterButtons) {
                other.classList.toggle(styles.filterButtonActive, other === button);
                other.setAttribute('aria-pressed', String(other === button));
            }
            this.renderGrid();
            if (this.cards[0]) this.cards[0].button.focus();
        }, {
            attributes: {'aria-pressed': String(filter.value === this.filter)},
            children: [
                document.createTextNode(filter.label),
                createElement('span', styles.filterCount, {text: String(count)})
            ]
        });
        button.classList.toggle(styles.filterButtonActive, filter.value === this.filter);
        return button;
    }

    // ---- Grouping costumes into a sequence -------------------------------------------------------------------

    createGroupingBar () {
        this.groupingToggle = createButton(styles.selectionButton, () => {
            this.groupingCostumes = !this.groupingCostumes;
            this.groupedCostumes.clear();
            this.updateGroupingBar();
            this.renderGrid();
        }, {attributes: {'aria-label': 'Select costumes for a group'}});
        this.groupingHint = createElement('span', styles.selectionHint);
        this.groupingCount = createElement('span', styles.selectionCount, {attributes: {'aria-live': 'polite'}});
        this.groupName = createElement('input', styles.groupNameInput, {
            attributes: {'aria-label': 'Costume group name'}
        });
        this.groupName.type = 'text';
        this.groupName.placeholder = 'Group name';
        this.groupName.value = 'Costume group';
        this.groupButton = createButton(styles.groupButton, () => this.createCostumeGroup(), {
            attributes: {'aria-label': 'Group selected costumes'},
            text: 'Group selected'
        });
        this.groupingTools = createElement('div', styles.selectionTools, {
            children: [this.groupingCount, this.groupName, this.groupButton]
        });
        this.groupingBar = createElement('div', styles.costumeSelectionBar, {
            children: [this.groupingToggle, this.groupingHint, this.groupingTools]
        });
        return this.groupingBar;
    }

    updateGroupingBar () {
        const canGroup = Boolean(this.manager && typeof this.manager.createCostumeGroup === 'function') &&
            this.items.filter(item => item.source === 'costume').length > 1;
        this.groupingBar.hidden = !canGroup;
        if (!canGroup) return;
        this.groupingToggle.textContent = this.groupingCostumes ? 'Cancel selection' : 'Select costumes';
        this.groupingToggle.setAttribute('aria-pressed', String(this.groupingCostumes));
        this.groupingHint.textContent = this.groupingCostumes ?
            'Click costumes to add frames' : 'Select 2+ costumes to make a sequence';
        this.groupingTools.hidden = !this.groupingCostumes;
        this.filterBar.hidden = this.groupingCostumes;
        this.groupingCount.textContent = `${this.groupedCostumes.size} selected`;
        this.groupButton.disabled = this.groupedCostumes.size < 2;
    }

    toggleGroupedCostume (item) {
        if (!this.groupedCostumes.delete(item.value)) this.groupedCostumes.add(item.value);
        this.updateGroupingBar();
        this.renderGrid();
        const card = this.cards.find(candidate => candidate.item === item);
        if (card) card.button.focus();
    }

    createCostumeGroup () {
        const costumes = this.items.filter(item => this.groupedCostumes.has(item.value));
        if (costumes.length < 2 || !this.vm.editingTarget) return;
        const group = this.manager.createCostumeGroup(
            this.vm.editingTarget.id,
            costumes.map(item => item.assetId || item.name),
            this.groupName.value
        );
        if (!group) return;
        const groupItem = getAssetItems(this.vm).find(item => (
            item.source === COSTUME_GROUP_SOURCE && item.name === group.name
        ));
        if (!groupItem) return;
        this.items.push(groupItem);
        this.groupedCostumes.clear();
        this.groupingCostumes = false;
        this.groupName.value = group.name;
        this.field.selectValue_(groupItem.value);
        this.replaceValue(groupItem);
        this.updateGroupingBar();
        this.renderGrid();
    }

    // ---- Grid ------------------------------------------------------------------------------------------------

    getVisibleItems () {
        if (this.groupingCostumes) return this.items.filter(item => item.source === 'costume');
        return this.items.filter(item => matchesFilter(item, this.filter) && (
            !this.query || String(item.name).toLowerCase()
                .includes(this.query)
        ));
    }

    renderGrid () {
        this.disposePreviews();
        this.grid.textContent = '';
        const items = this.getVisibleItems();
        this.cards = items.map(item => this.createCard(item));
        for (const card of this.cards) this.grid.appendChild(card.element);
        if (!items.length) this.grid.appendChild(this.createEmptyState());
        this.updateSelection();
    }

    createEmptyState () {
        const [title, hint] = this.items.length ?
            [`Nothing named “${this.searchInput.value.trim()}”`, 'Try another name or clear the search.'] :
            [this.texts.emptyTitle, this.texts.emptyHint];
        return createElement('div', styles.emptyState, {children: [
            createElement('strong', '', {text: title}),
            createElement('span', '', {text: hint})
        ]});
    }

    createCard (item) {
        const button = createButton(styles.selectButton, () => {
            if (this.groupingCostumes) {
                this.toggleGroupedCostume(item);
                return;
            }
            this.field.selectValue_(item.value);
            this.updateSelection();
            button.focus();
        }, {
            attributes: {'aria-label': `${item.label}: ${item.name}`, 'role': 'option'},
            children: [
                this.createPreview(item),
                createElement('span', styles.mediaMeta, {children: [
                    createElement('span', styles.mediaName, {text: item.name}),
                    createElement('span', styles.mediaType, {text: item.label})
                ]})
            ]
        });
        const element = createElement('div', styles.mediaItem, {children: [button]});
        if (item.deletable) element.appendChild(this.createDeleteButton(item, element));
        return {button, check: null, element, item};
    }

    // Mark the card of the stored value, and the costumes picked for a group.
    updateSelection () {
        for (const card of this.cards) {
            const selected = card.item.value === this.field.getValue();
            const grouped = this.groupingCostumes && this.groupedCostumes.has(card.item.value);
            card.button.setAttribute('aria-selected', String(selected));
            card.button.setAttribute('aria-checked', String(grouped));
            card.element.classList.toggle(styles.mediaItemSelected, selected);
            card.element.classList.toggle(styles.mediaItemMultiSelected, grouped);
            if ((selected || grouped) && !card.check) {
                card.check = createElement('span', styles.selectedCheck, {
                    children: [createSvgIcon(ICONS.check, styles.checkIcon)]
                });
                card.button.appendChild(card.check);
            } else if (!selected && !grouped && card.check) {
                card.button.removeChild(card.check);
                card.check = null;
            }
        }
    }

    createPreview (item) {
        const preview = createElement('span', `${styles.mediaPreview} ${styles[`preview${item.source}`] || ''}`);
        if (item.previewType === 'image' && item.previewUrl) {
            const image = createElement('img', '');
            image.alt = '';
            image.loading = 'lazy';
            image.src = item.previewUrl;
            preview.appendChild(image);
        } else if (item.previewType === 'video' && item.previewUrl) {
            const video = createElement('video', '');
            video.muted = true;
            video.playsInline = true;
            video.preload = 'metadata';
            video.src = item.previewUrl;
            preview.appendChild(video);
        } else if (item.previewType === 'font') {
            const sample = createElement('span', styles.fontSample, {text: 'Aa'});
            sample.style.fontFamily = item.family;
            preview.appendChild(sample);
        } else if (item.previewType === 'model') {
            this.renderModelPreview(item, preview);
        } else {
            preview.appendChild(createSvgIcon(
                item.previewType === 'sound' ? ICONS.sound : ICONS.image,
                styles.fallbackIcon
            ));
        }
        return preview;
    }

    renderModelPreview (item, preview) {
        const canvas = createElement('canvas', styles.modelCanvas);
        canvas.height = 180;
        canvas.width = 240;
        preview.appendChild(canvas);
        if (!this.manager || typeof this.manager.renderModelPreview !== 'function') return;
        const version = this.previewVersion;
        this.manager.renderModelPreview(item.model, canvas).then(renderer => {
            if (version !== this.previewVersion || !canvas.isConnected) {
                renderer.dispose();
                return;
            }
            this.previewRenderers.push(renderer);
            preview.classList.add(styles.previewReady);
        })
            .catch(error => log.warn(error));
    }

    // Deleting removes the asset from the sprite, so it takes a second, deliberate click.
    createDeleteButton (item, card) {
        let armed = false;
        let disarmTimer = null;
        const button = createButton(styles.deleteButton, event => {
            event.preventDefault();
            event.stopPropagation();
            const confirmed = armed;
            // eslint-disable-next-line no-use-before-define
            setArmed(!confirmed);
            if (confirmed) this.deleteItem(item);
        }, {children: [
            createSvgIcon(ICONS.delete, styles.deleteIcon),
            createElement('span', styles.deleteLabel, {text: 'Delete'})
        ]});
        const setArmed = value => {
            armed = value;
            if (disarmTimer) clearTimeout(disarmTimer);
            disarmTimer = armed ? setTimeout(() => setArmed(false), DELETE_CONFIRM_MS) : null;
            card.classList.toggle(styles.mediaItemConfirmDelete, armed);
            button.title = armed ? 'Click again to delete' : `Delete ${item.name}`;
            button.setAttribute('aria-label', `${armed ? 'Confirm delete' : 'Delete'} ${item.label}: ${item.name}`);
        };
        setArmed(false);
        button.addEventListener('blur', () => setArmed(false));
        return button;
    }

    deleteItem (item) {
        if (item.value === this.field.getValue()) {
            const others = this.items.filter(candidate => candidate.value !== item.value);
            const fallback = others.find(candidate => candidate.source === item.source) || others[0];
            if (fallback) this.replaceValue(fallback);
        }
        this.close(true);
        deleteAsset(this.vm, item);
    }

    handleGridKeyDown (event) {
        const currentIndex = this.cards.findIndex(card => card.button === document.activeElement);
        if (currentIndex < 0) return;
        let nextIndex = currentIndex;
        if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex++;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex--;
        if (event.key === 'Home') nextIndex = 0;
        if (event.key === 'End') nextIndex = this.cards.length - 1;
        if (nextIndex === currentIndex) return;
        event.preventDefault();
        this.cards[Math.max(0, Math.min(this.cards.length - 1, nextIndex))].button.focus();
    }

    // ---- Dropped and pasted files ----------------------------------------------------------------------------

    createDropOverlay () {
        this.dropOverlay = createElement('div', styles.dropOverlay, {
            attributes: {'aria-hidden': 'true', 'aria-label': 'Drop files to import', 'role': 'status'},
            children: [
                createSvgIcon(ICONS.import, styles.dropIcon),
                createElement('span', '', {text: 'Drop files to import'})
            ]
        });
        return this.dropOverlay;
    }

    listenForFiles (picker) {
        // Entering a child fires dragenter for it before dragleave for its parent.
        let dragDepth = 0;
        const setDragDepth = depth => {
            dragDepth = depth;
            picker.classList.toggle(styles.mediaPickerDragging, depth > 0);
            this.dropOverlay.setAttribute('aria-hidden', String(depth === 0));
        };
        const importFiles = (event, files) => {
            event.preventDefault();
            event.stopPropagation();
            if (!files.length) return;
            this.close(true);
            this.field.importFiles_(files);
        };
        picker.addEventListener('paste', event => {
            const files = getClipboardFiles(event.clipboardData);
            if (files.length) importFiles(event, files);
        });
        picker.addEventListener('dragenter', event => {
            if (!hasFileTransfer(event.dataTransfer)) return;
            event.preventDefault();
            setDragDepth(dragDepth + 1);
        });
        picker.addEventListener('dragover', event => {
            if (!hasFileTransfer(event.dataTransfer)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
            setDragDepth(Math.max(1, dragDepth));
        });
        picker.addEventListener('dragleave', () => {
            if (dragDepth > 0) setDragDepth(dragDepth - 1);
        });
        picker.addEventListener('drop', event => {
            const files = Array.from((event.dataTransfer && event.dataTransfer.files) || []);
            if (!hasFileTransfer(event.dataTransfer) && !files.length) return;
            setDragDepth(0);
            importFiles(event, files);
        });
    }

    focus () {
        const selected = this.cards.find(card => card.item.value === this.field.getValue()) || this.cards[0];
        (selected ? selected.button : this.importButton).focus();
    }

    disposePreviews () {
        this.previewVersion++;
        this.previewRenderers.forEach(renderer => renderer.dispose());
        this.previewRenderers = [];
    }
}

/**
 * The field whose dropdown is the media picker. `pickerKind` turns it into a picker for one kind of media:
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
    const closeDropDown = immediately => {
        if (immediately) ScratchBlocks.DropDownDiv.hideWithoutAnimation();
        else ScratchBlocks.DropDownDiv.hide();
    };
    class MediaField extends ScratchBlocks.FieldDropdown {
        constructor () {
            super(assetOptions, assetValidator);
            this.picker_ = null;
            this.outsideCloseListener_ = null;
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
            else chooseFiles(FONT_IMPORT_ACCEPT, importFonts);
        }

        selectValue_ (requestedValue) {
            let value = this.callValidator(requestedValue);
            if (typeof value === 'undefined') value = requestedValue;
            if (value !== null) {
                this.setValue(value);
                this.refreshDisplay_();
            }
            ScratchBlocks.Events.setGroup(false);
        }

        // Store an item in the block directly, for media the field's own value does not know yet.
        replaceValue_ (item) {
            if (fontsOnly) {
                persistFontValue(vm, ScratchBlocks, getLiveBlock(this.sourceBlock_), pickerKind.fieldName, item.value);
                return;
            }
            const selection = decodeDrawAsset(item.value, item.source);
            persistDrawAsset(vm, this.getDrawBlock_(), selection.source, selection.asset);
        }

        refreshDisplay_ () {
            const selectedOption = this.getOptions().find(option => option[1] === this.getValue());
            if (selectedOption) this.setText(selectedOption[0]);
        }

        onHide () {
            if (this.outsideCloseListener_) {
                document.removeEventListener('pointerdown', this.outsideCloseListener_, true);
                this.outsideCloseListener_ = null;
            }
            if (this.picker_) this.picker_.disposePreviews();
            this.picker_ = null;
            super.onHide();
        }

        showEditor_ () {
            this.dropDownOpen_ = true;
            ScratchBlocks.DropDownDiv.hideWithoutAnimation();
            ScratchBlocks.DropDownDiv.clearContent();
            const block = this.getDrawBlock_();
            if (block && typeof block.setWarningText === 'function') block.setWarningText(null);

            const picker = new MediaPicker(this, vm, {
                close: closeDropDown,
                fontsOnly,
                replaceValue: item => this.replaceValue_(item)
            });
            this.picker_ = picker;
            const boundsElement = this.sourceBlock_.workspace.getParentSvg().parentNode;
            const availableWidth = Math.max(240, boundsElement.clientWidth - 16);
            picker.element.style.setProperty('--media-picker-available-width', `${availableWidth}px`);
            ScratchBlocks.DropDownDiv.getContentDiv().appendChild(picker.element);

            ScratchBlocks.DropDownDiv.setColour('var(--ui-modal-background)', 'var(--ui-black-transparent)');
            ScratchBlocks.DropDownDiv.setCategory(this.sourceBlock_.getCategory());
            ScratchBlocks.DropDownDiv.setBoundsElement(boundsElement);
            ScratchBlocks.DropDownDiv.showPositionedByBlock(this, this.sourceBlock_, this.onHide.bind(this));
            this.outsideCloseListener_ = event => {
                if (!picker.element.contains(event.target)) closeDropDown();
            };
            document.addEventListener('pointerdown', this.outsideCloseListener_, true);

            picker.focus();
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

export {createMediaField, defineFontMenuBlock};
