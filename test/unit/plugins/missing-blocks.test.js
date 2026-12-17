/**
 * @jest-environment jsdom
 */
import {defineMissingBlockPlaceholders} from '../../../src/lib/plugins/missing-blocks';

describe('placeholders for blocks of missing plugins', () => {
    test('defines unknown block types with their inputs and fields so the workspace loads', () => {
        const parser = new DOMParser();
        const dom = parser.parseFromString(`<xml>
            <block type="penfx_gaussianBlur" id="a">
                <value name="VALUE"><shadow type="math_number"><field name="NUM">5</field></shadow></value>
                <value name="TYPE"><shadow type="penfx_menu_gaussianType"><field name="gaussianType">normal</field></shadow></value>
            </block>
        </xml>`, 'text/xml');
        const ScratchBlocks = {Blocks: {math_number: {}}, FieldTextInput: function () {}};
        const defined = defineMissingBlockPlaceholders(ScratchBlocks, dom.documentElement);
        expect(defined.sort()).toEqual(['penfx_gaussianBlur', 'penfx_menu_gaussianType']);
        expect(ScratchBlocks.Blocks.penfx_gaussianBlur.shadingPlaceholder).toBe(true);

        const calls = [];
        const input = {appendField: (...args) => {
            calls.push(['field', ...args]);
            return input;
        }};
        const block = {
            appendDummyInput: () => input,
            appendValueInput: name => {
                calls.push(['value', name]);
                return input;
            },
            appendStatementInput: name => calls.push(['statement', name]),
            setInputsInline: () => {},
            setColour: () => {},
            setOutput: () => calls.push(['output']),
            setOutputShape: () => {},
            setPreviousStatement: () => calls.push(['previous']),
            setNextStatement: () => {},
            setTooltip: () => {}
        };
        ScratchBlocks.Blocks.penfx_gaussianBlur.init.call(block);
        expect(calls).toEqual(expect.arrayContaining([['value', 'VALUE'], ['value', 'TYPE'], ['previous']]));
        calls.length = 0;
        ScratchBlocks.Blocks.penfx_menu_gaussianType.init.call(block);
        expect(calls).toEqual(expect.arrayContaining([['output']]));
    });
});
