import {
    PRIMARY,
    SECONDARY,
    SHAPE_TYPES,
    TERTIARY,
    decodeDrawAsset,
    encodeDrawAsset,
    normalizeShapeType
} from '../../scratch-vm/src/lib/object-blocks';
import {localize, resolveLocale} from '../../scratch-vm/src/lib/movie-block-l10n';
import useObjectRows from './object-block-rows';
import installObjectCompositionBlockDefinitions from './object-composition-blocks-ui';
import {
    DRAW_MEDIA_MENU,
    IMPORT_VALUE,
    getAssetOptions,
    getDrawBlock,
    getDrawInputVisibility,
    getFieldSourceBlock,
    normalizeVideoMode,
    openImportPicker
} from './object-media';
import {createMediaField} from './object-media-picker';

// ScratchBlocks definitions of the Objects category that the extension's getInfo() cannot describe: blocks with custom
// fields, inputs that depend on the chosen media, and several rows. Grouping and time blocks are in
// object-composition-blocks-ui.js.

// Inputs of the draw block that begin a new row: one row per vector, size, dimensions and time range.
const DRAW_ROW_STARTS = ['PX', 'RX', 'SX', 'SIZE', 'WIDTH', 'T1'];
const DRAW_TRANSFORM_INPUTS = ['PX', 'PY', 'PZ', 'RX', 'RY', 'RZ', 'SX', 'SY', 'SZ', 'SIZE', 'WIDTH', 'HEIGHT'];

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

// Show or hide an input together with the block connected to it.
// Returns whether the visibility changed.
const setInputVisible = (block, inputName, visible) => {
    const input = block.getInput(inputName);
    if (!input) return false;
    const changed = input.isVisible() !== visible;
    const renderList = input.setVisible(visible);
    if (!visible && input.connection) {
        input.connection.hideAll();
        const childBlock = input.connection.targetBlock();
        if (childBlock && childBlock.getSvgRoot()) {
            childBlock.getSvgRoot().style.display = 'none';
            childBlock.rendered = false;
        }
    } else if (visible && block.rendered) {
        for (const revealed of renderList) revealed.render();
    }
    return changed;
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
            addTransformInputs(this);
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
                if (setInputVisible(this, inputName, visible)) visibilityChanged = true;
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
            addTransformInputs(this);
            this.appendValueInput('INNER').appendField('radius:');
            this.appendValueInput('OUTER');
            this.appendValueInput('WIDTH').appendField('width:');
            this.appendValueInput('HEIGHT').appendField('height:');
            addShapeAppearanceInputs(this);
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
            const shape = normalizeShapeType(this.getFieldValue('SHAPE'));
            setInputVisible(this, 'RATIO', ['star', 'curved star', 'flower'].includes(shape));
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

export {DRAW_ROW_STARTS};
export default installObjectBlockDefinitions;
