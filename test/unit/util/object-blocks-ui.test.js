import {DRAW_ROW_STARTS} from '../../../src/lib/object-blocks-ui';
import useObjectRows from '../../../src/lib/object-block-rows';
import {createMediaField, defineFontMenuBlock} from '../../../src/lib/object-media-picker';

const createFakeDocument = () => {
    const fakeDocument = {activeElement: null};
    const documentListeners = {};
    const createElement = tagName => {
        const attributes = new Map();
        const classNames = new Set();
        const listeners = {};
        const element = {
            _listeners: listeners,
            appendChild: child => {
                if (child.parentNode) child.parentNode.removeChild(child);
                child.parentNode = element;
                element.children.push(child);
                return child;
            },
            children: [],
            classList: {
                add: (...names) => names.filter(Boolean).forEach(name => classNames.add(name)),
                contains: name => classNames.has(name),
                remove: (...names) => names.filter(Boolean).forEach(name => classNames.delete(name)),
                toggle: (name, force) => {
                    if (!name) return false;
                    const enabled = typeof force === 'boolean' ? force : !classNames.has(name);
                    if (enabled) classNames.add(name);
                    else classNames.delete(name);
                    return enabled;
                }
            },
            click: () => {
                if (listeners.click) listeners.click({preventDefault: jest.fn(), stopPropagation: jest.fn()});
            },
            contains: target => target === element || element.children.some(child => child.contains(target)),
            focus: () => {
                fakeDocument.activeElement = element;
            },
            getAttribute: name => attributes.has(name) ? attributes.get(name) : null,
            parentNode: null,
            insertBefore: (child, reference) => {
                if (child.parentNode) child.parentNode.removeChild(child);
                const index = element.children.indexOf(reference);
                child.parentNode = element;
                element.children.splice(index < 0 ? element.children.length : index, 0, child);
                return child;
            },
            removeChild: child => {
                const index = element.children.indexOf(child);
                if (index >= 0) element.children.splice(index, 1);
                child.parentNode = null;
                return child;
            },
            setAttribute: (name, value) => attributes.set(name, String(value)),
            setAttributeNS: (namespace, name, value) => attributes.set(name, String(value)),
            style: {setProperty: jest.fn()},
            tagName
        };
        Object.defineProperty(element, 'className', {
            get: () => Array.from(classNames).join(' '),
            set: value => {
                classNames.clear();
                String(value || '').split(/\s+/).filter(Boolean).forEach(name => classNames.add(name));
            }
        });
        Object.defineProperty(element, 'textContent', {
            get: () => element._textContent || '',
            set: value => {
                element._textContent = String(value);
                if (value === '') {
                    element.children.forEach(child => {
                        child.parentNode = null;
                    });
                    element.children = [];
                }
            }
        });
        Object.defineProperty(element, 'firstChild', {
            get: () => element.children[0] || null
        });
        element.addEventListener = (name, listener) => {
            listeners[name] = listener;
        };
        return element;
    };
    fakeDocument.createElement = createElement;
    fakeDocument.body = createElement('body');
    fakeDocument.createElementNS = (namespace, tagName) => createElement(tagName);
    fakeDocument.createTextNode = value => {
        const node = createElement('#text');
        node.textContent = value;
        return node;
    };
    fakeDocument.addEventListener = (name, listener) => {
        documentListeners[name] = listener;
    };
    fakeDocument.removeEventListener = (name, listener) => {
        if (documentListeners[name] === listener) delete documentListeners[name];
    };
    fakeDocument.pointerDown = target => {
        if (documentListeners.pointerdown) documentListeners.pointerdown({target});
    };
    return fakeDocument;
};

const findByLabel = (root, label) => {
    if (root.getAttribute && root.getAttribute('aria-label') === label) return root;
    for (const child of root.children || []) {
        const match = findByLabel(child, label);
        if (match) return match;
    }
    return null;
};

describe('Objects draw media picker', () => {
    test('stays open after a selection, imports dropped files, and closes explicitly', async () => {
        const originalDocument = global.document;
        const fakeDocument = createFakeDocument();
        global.document = fakeDocument;
        const content = fakeDocument.createElement('div');
        class FieldDropdown {
            constructor (options, validator) {
                this.options_ = options;
                this.validator_ = validator;
                this.value_ = 'costume:One';
            }

            callValidator (value) {
                return this.validator_.call(this, value);
            }

            getOptions () {
                return this.options_.call(this);
            }

            getValue () {
                return this.value_;
            }

            onHide () {}

            setText () {}

            setValue (value) {
                this.value_ = value;
            }
        }
        const ScratchBlocks = {
            DropDownDiv: {
                clearContent: jest.fn(() => {
                    content.textContent = '';
                }),
                getContentDiv: jest.fn(() => content),
                hide: jest.fn(),
                hideWithoutAnimation: jest.fn(),
                setBoundsElement: jest.fn(),
                setCategory: jest.fn(),
                setColour: jest.fn(),
                showPositionedByBlock: jest.fn()
            },
            Events: {setGroup: jest.fn()},
            FieldDropdown
        };
        const boundsElement = {clientWidth: 640};
        const importedFile = {name: 'Dropped.png'};
        const manager = {
            getModels: jest.fn(() => []),
            getVideos: jest.fn(() => []),
            importFiles: jest.fn(() => Promise.resolve([{name: 'Dropped', source: 'costume'}]))
        };
        const costumes = [{name: 'One'}, {name: 'Two'}];
        const vm = {
            editingTarget: {
                getCostumes: () => costumes,
                id: 'sprite'
            },
            runtime: {movieAssetManager: manager}
        };
        const MediaField = createMediaField(ScratchBlocks, vm, () => [], value => value);
        const field = new MediaField();
        field.sourceBlock_ = {
            getFieldValue: name => (name === 'ASSET' ? 'costume:One' : 'costume'),
            getCategory: () => 'Objects',
            setDrawAsset_: jest.fn(),
            workspace: {
                getParentSvg: () => ({parentNode: boundsElement})
            }
        };

        try {
            field.showEditor_();
            const firstItem = findByLabel(content, 'Costume: One');
            const secondItem = findByLabel(content, 'Costume: Two');
            const closeButton = findByLabel(content, 'Close media picker');
            const picker = findByLabel(content, 'Choose media for draw');
            const dropOverlay = findByLabel(content, 'Drop files to import');

            expect(ScratchBlocks.DropDownDiv.showPositionedByBlock).toHaveBeenCalledWith(
                field,
                field.sourceBlock_,
                expect.any(Function)
            );
            expect(findByLabel(content, 'Media picker view')).toBeNull();
            expect(findByLabel(content, 'Edit selected costume')).toBeNull();
            secondItem.click();

            expect(field.getValue()).toBe('costume:Two');
            expect(firstItem.getAttribute('aria-selected')).toBe('false');
            expect(secondItem.getAttribute('aria-selected')).toBe('true');
            expect(ScratchBlocks.DropDownDiv.hide).not.toHaveBeenCalled();
            expect(fakeDocument.activeElement).toBe(secondItem);

            const dataTransfer = {
                dropEffect: 'none',
                files: [importedFile],
                types: ['Files']
            };
            const dragEvent = {
                dataTransfer,
                preventDefault: jest.fn(),
                stopPropagation: jest.fn()
            };
            picker._listeners.dragenter(dragEvent);
            picker._listeners.dragenter(dragEvent);
            expect(dropOverlay.getAttribute('aria-hidden')).toBe('false');
            picker._listeners.dragleave(dragEvent);
            expect(dropOverlay.getAttribute('aria-hidden')).toBe('false');
            picker._listeners.dragover(dragEvent);
            expect(dataTransfer.dropEffect).toBe('copy');
            picker._listeners.drop(dragEvent);
            await Promise.resolve();
            await Promise.resolve();

            expect(dragEvent.preventDefault).toHaveBeenCalled();
            expect(dragEvent.stopPropagation).toHaveBeenCalled();
            expect(dropOverlay.getAttribute('aria-hidden')).toBe('true');
            expect(manager.importFiles).toHaveBeenCalledWith('sprite', [importedFile], {modelName: ''});
            expect(field.sourceBlock_.setDrawAsset_).toHaveBeenCalledWith('costume', 'Dropped');

            fakeDocument.pointerDown(fakeDocument.createElement('main'));
            expect(ScratchBlocks.DropDownDiv.hide).toHaveBeenCalledTimes(1);

            closeButton.click();
            expect(ScratchBlocks.DropDownDiv.hide).toHaveBeenCalledTimes(2);

            costumes[1].name = 'Renamed';
            field.showEditor_();
            expect(findByLabel(content, 'Costume: Renamed')).not.toBeNull();
            expect(findByLabel(content, 'Costume: Two')).toBeNull();

            field.onHide();
        } finally {
            global.document = originalDocument;
        }
    });

    test('selects multiple costumes and stores a named costume group as the draw asset', () => {
        const originalDocument = global.document;
        const fakeDocument = createFakeDocument();
        global.document = fakeDocument;
        const content = fakeDocument.createElement('div');
        const costumes = [
            {assetId: 'svg-one', name: 'One'},
            {assetId: 'svg-two', name: 'Two'}
        ];
        let groups = [];
        class FieldDropdown {
            constructor () {
                this.value_ = 'costume:One';
            }

            callValidator (value) {
                return value;
            }

            getOptions () {
                return [];
            }

            getValue () {
                return this.value_;
            }

            onHide () {}

            setText () {}

            setValue (value) {
                this.value_ = value;
            }
        }
        const manager = {
            createCostumeGroup: jest.fn((targetId, assetIds, name) => {
                const group = {costumeAssetIds: assetIds, name: name || 'Costume group'};
                groups = [group];
                return group;
            }),
            getCostumeGroupCostumes: jest.fn((target, group) => costumes.filter(costume => (
                group.costumeAssetIds.includes(costume.assetId)
            ))),
            getCostumeGroups: jest.fn(() => groups),
            getModels: jest.fn(() => []),
            getVideos: jest.fn(() => [])
        };
        const ScratchBlocks = {
            DropDownDiv: {
                clearContent: jest.fn(() => {
                    content.textContent = '';
                }),
                getContentDiv: jest.fn(() => content),
                hide: jest.fn(),
                hideWithoutAnimation: jest.fn(),
                setBoundsElement: jest.fn(),
                setCategory: jest.fn(),
                setColour: jest.fn(),
                showPositionedByBlock: jest.fn()
            },
            Events: {setGroup: jest.fn()},
            FieldDropdown
        };
        const vm = {
            editingTarget: {
                getCostumes: () => costumes,
                id: 'sprite'
            },
            runtime: {movieAssetManager: manager}
        };
        const MediaField = createMediaField(ScratchBlocks, vm, () => [], value => value);
        const field = new MediaField();
        field.sourceBlock_ = {
            getFieldValue: name => (name === 'ASSET' ? field.getValue() : 'costume'),
            getCategory: () => 'Objects',
            setDrawAsset_: jest.fn(),
            workspace: {
                getParentSvg: () => ({parentNode: {clientWidth: 640}})
            }
        };

        try {
            field.showEditor_();
            findByLabel(content, 'Select costumes for a group').click();
            findByLabel(content, 'Costume: One').click();
            findByLabel(content, 'Costume: Two').click();
            const groupName = findByLabel(content, 'Costume group name');
            groupName.value = 'Walk';
            findByLabel(content, 'Group selected costumes').click();

            expect(manager.createCostumeGroup).toHaveBeenCalledWith(
                'sprite',
                ['svg-one', 'svg-two'],
                'Walk'
            );
            expect(field.getValue()).toBe('costume-group:Walk');
            expect(field.sourceBlock_.setDrawAsset_).toHaveBeenCalledWith('costume-group', 'Walk');
            expect(findByLabel(content, 'Costume group: Walk')).not.toBeNull();
        } finally {
            global.document = originalDocument;
        }
    });

    test('deleting media replaces the stored value only while that media is the chosen one', () => {
        const originalDocument = global.document;
        const fakeDocument = createFakeDocument();
        global.document = fakeDocument;
        const content = fakeDocument.createElement('div');
        class FieldDropdown {
            constructor () {
                this.value_ = 'costume:One';
            }

            callValidator (value) {
                return value;
            }

            getOptions () {
                return [];
            }

            getValue () {
                return this.value_;
            }

            onHide () {}

            setText () {}

            setValue (value) {
                this.value_ = value;
            }
        }
        const ScratchBlocks = {
            DropDownDiv: {
                clearContent: () => {
                    content.textContent = '';
                },
                getContentDiv: () => content,
                hide: jest.fn(),
                hideWithoutAnimation: jest.fn(),
                setBoundsElement: jest.fn(),
                setCategory: jest.fn(),
                setColour: jest.fn(),
                showPositionedByBlock: jest.fn()
            },
            Events: {setGroup: jest.fn()},
            FieldDropdown
        };
        const vm = {
            deleteCostume: jest.fn(() => true),
            editingTarget: {
                getCostumes: () => [{name: 'One'}, {name: 'Two'}, {name: 'Three'}],
                id: 'sprite'
            },
            runtime: {}
        };
        const MediaField = createMediaField(ScratchBlocks, vm, () => [], value => value);
        const field = new MediaField();
        field.sourceBlock_ = {
            getCategory: () => 'Objects',
            getFieldValue: () => field.getValue(),
            setDrawAsset_: jest.fn(),
            workspace: {getParentSvg: () => ({parentNode: {clientWidth: 640}})}
        };
        const deleteCostume = name => {
            const button = findByLabel(content, `Delete Costume: ${name}`);
            button.click();
            expect(button.getAttribute('aria-label')).toBe(`Confirm delete Costume: ${name}`);
            button.click();
        };

        try {
            field.showEditor_();
            findByLabel(content, 'Costume: Two').click();
            deleteCostume('One');
            expect(vm.deleteCostume).toHaveBeenLastCalledWith(0);
            expect(field.sourceBlock_.setDrawAsset_).not.toHaveBeenCalled();

            field.showEditor_();
            deleteCostume('Two');
            expect(vm.deleteCostume).toHaveBeenLastCalledWith(1);
            expect(field.sourceBlock_.setDrawAsset_).toHaveBeenCalledWith('costume', 'One');
            field.onHide();
        } finally {
            global.document = originalDocument;
        }
    });

    test('a font menu shows only fonts, stores the font value and imports dropped fonts into the menu', async () => {
        const originalDocument = global.document;
        const fakeDocument = createFakeDocument();
        global.document = fakeDocument;
        const content = fakeDocument.createElement('div');
        class FieldDropdown {
            constructor (options, validator) {
                this.options_ = options;
                this.validator_ = validator;
                this.value_ = 'serif';
            }

            callValidator (value) {
                return this.validator_.call(this, value);
            }

            getOptions () {
                return this.options_.call(this);
            }

            getValue () {
                return this.value_;
            }

            onHide () {}

            setText () {}

            setValue (value) {
                this.value_ = value;
            }
        }
        const ScratchBlocks = {
            Blocks: {},
            DropDownDiv: {
                clearContent: jest.fn(() => {
                    content.textContent = '';
                }),
                getContentDiv: jest.fn(() => content),
                hide: jest.fn(),
                hideWithoutAnimation: jest.fn(),
                setBoundsElement: jest.fn(),
                setCategory: jest.fn(),
                setColour: jest.fn(),
                showPositionedByBlock: jest.fn()
            },
            Events: {setGroup: jest.fn()},
            FieldDropdown,
            OUTPUT_SHAPE_ROUND: 2
        };
        const fonts = [{name: 'My Font', family: 'My Font Family'}];
        const manager = {
            getModels: jest.fn(() => []),
            getVideos: jest.fn(() => []),
            importFiles: jest.fn(() => Promise.resolve([{name: 'Dropped Font', source: 'text'}]))
        };
        const changeBlock = jest.fn();
        const vm = {
            editingTarget: {
                blocks: {changeBlock, getBlock: id => (id === 'menu' ? {id} : null)},
                getCostumes: () => [{name: 'Costume'}],
                id: 'sprite'
            },
            runtime: {fontManager: {getFonts: () => fonts}, movieAssetManager: manager}
        };

        defineFontMenuBlock(ScratchBlocks, vm, {menu: 'myFont'});
        const definition = ScratchBlocks.Blocks.objects_menu_myFont;
        let field;
        const block = {
            appendDummyInput: () => ({appendField: (newField, name) => {
                expect(name).toBe('myFont');
                field = newField;
            }}),
            getCategory: () => 'Objects',
            getFieldValue: () => field.getValue(),
            id: 'menu',
            setColour: jest.fn(),
            setFieldValue: jest.fn(value => field.setValue(value)),
            setInputsInline: jest.fn(),
            setOutput: jest.fn(),
            setOutputShape: jest.fn(),
            type: 'objects_menu_myFont',
            workspace: {getParentSvg: () => ({parentNode: {clientWidth: 640}})}
        };
        definition.init.call(block);
        field.sourceBlock_ = block;

        try {
            field.showEditor_();
            const picker = findByLabel(content, 'Choose a font');
            expect(picker).not.toBeNull();
            expect(findByLabel(content, 'Costume: Costume')).toBeNull();
            expect(findByLabel(content, 'Font: Sans Serif')).not.toBeNull();
            expect(findByLabel(content, 'Filter media').children).toHaveLength(0);

            findByLabel(content, 'Font: My Font').click();
            expect(field.getValue()).toBe('My Font');

            const dragEvent = {
                dataTransfer: {files: [{name: 'Dropped.ttf'}], types: ['Files']},
                preventDefault: jest.fn(),
                stopPropagation: jest.fn()
            };
            picker._listeners.drop(dragEvent);
            await Promise.resolve();
            await Promise.resolve();

            expect(manager.importFiles).toHaveBeenCalledWith('sprite', [{name: 'Dropped.ttf'}]);
            expect(changeBlock).toHaveBeenCalledWith({
                element: 'field', id: 'menu', name: 'myFont', value: 'Dropped Font'
            });
            expect(field.getValue()).toBe('Dropped Font');
            field.onHide();
        } finally {
            global.document = originalDocument;
        }
    });
});

describe('Objects block rows', () => {
    test('break the draw block into position, rotation, scale, size, dimensions and time rows', () => {
        const inputs = {};
        const block = {getInput: name => inputs[name] || null};
        for (const name of ['TEXT', 'PX', 'PY', 'RX', 'SX', 'SIZE', 'WIDTH', 'HEIGHT', 'T1', 'T2']) inputs[name] = {name};
        useObjectRows({}, block, DRAW_ROW_STARTS);
        expect(Object.keys(inputs).filter(name => inputs[name].objectStartRow_))
            .toEqual(['PX', 'RX', 'SX', 'SIZE', 'WIDTH', 'T1']);
        expect(typeof block.renderCompute_).toBe('function');
        expect(typeof block.renderDrawRight_).toBe('function');
    });

    test('end at the last input of the widest row', () => {
        const INPUT_VALUE = 1;
        const SEP_SPACE_X = 8;
        const PADDING = 8;
        const ScratchBlocks = {
            INPUT_VALUE,
            BlockSvg: {
                CORNER_RADIUS: 4,
                INLINE_PADDING_Y: 4,
                INPUT_AND_FIELD_MIN_X: 48,
                SEP_SPACE_X,
                STATEMENT_INPUT_EDGE_WIDTH: 0,
                TOP_RIGHT_CORNER: '',
                getAlignedCursor_: cursorX => cursorX
            }
        };
        const makeInput = (name, fieldWidths, inputWidth) => ({
            connection: inputWidth ? {
                setOffsetInBlock: jest.fn(),
                targetBlock: () => ({getHeightWidth: () => ({height: 32, width: inputWidth})}),
                type: INPUT_VALUE
            } : null,
            fieldRow: fieldWidths.map(width => ({getSize: () => ({height: 16, width})})),
            isVisible: () => true,
            name,
            type: inputWidth ? INPUT_VALUE : 5
        });
        const inputs = [
            makeInput('NAME', [60], 0),
            makeInput('PX', [60], 40),
            makeInput('COLOR', [50], 40),
            makeInput('INTENSITY', [70, 10], 40),
            makeInput('SHADOW', [60, 10], 40)
        ];
        const inputPositions = {};
        const block = {
            computeInputHeight_: () => 32,
            computeInputWidth_: () => 0,
            computeRightEdge_: rightEdge => rightEdge,
            createRowForInput_: () => Object.assign([], {height: 0, paddingEnd: PADDING, paddingStart: PADDING}),
            getInput: name => inputs.find(input => input.name === name),
            inputList: inputs,
            previousConnection: {},
            // Like ScratchBlocks, which leaves a gap after every field.
            renderFields_: (fields, cursorX) => fields.reduce(
                (x, field) => x + field.renderWidth + SEP_SPACE_X, cursorX
            ),
            renderInputShape_: (input, x) => {
                inputPositions[input.name] = x;
            },
            width: 0
        };
        useObjectRows(ScratchBlocks, block, ['PX', 'COLOR']);
        const rows = block.renderCompute_(0);
        block.renderDrawRight_([], rows, 0);
        expect(rows.map(row => row.length)).toEqual([1, 1, 3]);
        expect(rows.rightEdge).toBe(inputPositions.SHADOW + 40 + PADDING);
    });
});
