import {PRIMARY, SECONDARY, TERTIARY} from '../../scratch-vm/src/lib/object-blocks';
import {localize} from '../../scratch-vm/src/lib/movie-block-l10n';
import useObjectRows from './object-block-rows';

// ScratchBlocks definitions of the light blocks in the Objects category. Each entry of `inputs` is [name, label, unit].

const POSITION_INPUTS = [['PX', 'position x:'], ['PY', 'y:'], ['PZ', 'z:']];
const TARGET_INPUTS = [['TX', 'target x:'], ['TY', 'y:'], ['TZ', 'z:']];
const LIGHT_INPUTS = [['COLOR', 'color:'], ['INTENSITY', 'intensity:', '%']];
const SHADOW_INPUT = ['SHADOW', 'shadow:', '%'];
// Inputs that begin a new row.
const ROW_STARTS = ['PX', 'TX', 'ANGLE', 'RADIUS', 'COLOR'];

const LIGHT_BLOCKS = {
    objects_ambientLight: {
        name: ['ambient light', '環境光', 'かんきょうこう'],
        inputs: LIGHT_INPUTS,
        rowStarts: []
    },
    objects_directionalLight: {
        name: ['directional light', '平行光源', 'へいこうこうげん'],
        inputs: [...POSITION_INPUTS, ...TARGET_INPUTS, ...LIGHT_INPUTS, SHADOW_INPUT],
        rowStarts: ROW_STARTS
    },
    objects_pointLight: {
        name: ['point light', '点光源', 'てんこうげん'],
        inputs: [...POSITION_INPUTS, ['RADIUS', 'radius:'], ...LIGHT_INPUTS, SHADOW_INPUT],
        rowStarts: ROW_STARTS
    },
    objects_spotLight: {
        name: ['spot light', 'スポットライト', 'すぽっとらいと'],
        inputs: [
            ...POSITION_INPUTS,
            ...TARGET_INPUTS,
            ['ANGLE', 'angle:'],
            ['SOFTNESS', 'softness:', '%'],
            ['RADIUS', 'radius:'],
            ...LIGHT_INPUTS,
            SHADOW_INPUT
        ],
        rowStarts: ['PX', 'TX', 'ANGLE', 'COLOR']
    },
    objects_clearLights: {
        name: ['clear lights', 'ライトを消す', 'らいとをけす'],
        inputs: [],
        rowStarts: []
    }
};

const installObjectLightBlockDefinitions = (ScratchBlocks, locale = 'en') => {
    Object.keys(LIGHT_BLOCKS).forEach(opcode => {
        const {inputs, name, rowStarts} = LIGHT_BLOCKS[opcode];
        ScratchBlocks.Blocks[opcode] = {
            init: function () {
                this.appendDummyInput('LIGHT').appendField(localize(locale, ...name));
                for (const [inputName, label, unit] of inputs) {
                    const input = this.appendValueInput(inputName).appendField(label);
                    if (unit) input.appendField(unit);
                }
                this.setInputsInline(true);
                this.setColour(PRIMARY, SECONDARY, TERTIARY);
                this.setPreviousStatement(true);
                this.setNextStatement(true);
                this.setOutputShape(ScratchBlocks.OUTPUT_SHAPE_SQUARE);
                if (rowStarts.length) useObjectRows(ScratchBlocks, this, rowStarts);
            }
        };
    });
};

export default installObjectLightBlockDefinitions;
