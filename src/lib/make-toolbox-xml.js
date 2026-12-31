import LazyScratchBlocks from './tw-lazy-scratch-blocks';
import {defaultBlockColors} from './themes';
import {localize} from '../../scratch-vm/src/lib/movie-block-l10n';

const categorySeparator = '<sep gap="36"/>';

const blockSeparator = '<sep gap="36"/>'; // At default scale, about 28px

const translate = (id, english) => {
    if (LazyScratchBlocks.isLoaded()) {
        return LazyScratchBlocks.get().ScratchMsgs.translate(id, english);
    }
    return english;
};

// Each function returns the XML of one category. A category's secondaryColour matches the blocks' tertiary color,
// both used for border color.
const motion = function (colors, locale) {
    return `
    <category name="${localize(locale, 'Camera', 'カメラ')}" id="motion"
        colour="${colors.primary}" secondaryColour="${colors.tertiary}">
        <block type="motion_setcameraenabled">
            <field name="STATE">on</field>
        </block>
        <block type="motion_setcamerato">
            <value name="X"><shadow type="math_number"><field name="NUM">0</field></shadow></value>
            <value name="Y"><shadow type="math_number"><field name="NUM">0</field></shadow></value>
            <value name="Z"><shadow type="math_number"><field name="NUM">0</field></shadow></value>
        </block>
        <block type="motion_setcamerax">
            <value name="X"><shadow type="math_number"><field name="NUM">0</field></shadow></value>
        </block>
        <block type="motion_setcameray">
            <value name="Y"><shadow type="math_number"><field name="NUM">0</field></shadow></value>
        </block>
        <block type="motion_setcameraz">
            <value name="Z"><shadow type="math_number"><field name="NUM">0</field></shadow></value>
        </block>
        <block type="motion_changecameraxby">
            <value name="X"><shadow type="math_number"><field name="NUM">10</field></shadow></value>
        </block>
        <block type="motion_changecamerayby">
            <value name="Y"><shadow type="math_number"><field name="NUM">10</field></shadow></value>
        </block>
        <block type="motion_changecamerazby">
            <value name="Z"><shadow type="math_number"><field name="NUM">10</field></shadow></value>
        </block>
        <block type="motion_setcamerarotation">
            <value name="X"><shadow type="math_angle"><field name="NUM">0</field></shadow></value>
            <value name="Y"><shadow type="math_angle"><field name="NUM">0</field></shadow></value>
            <value name="Z"><shadow type="math_angle"><field name="NUM">0</field></shadow></value>
        </block>
        <block type="motion_changecamerarotationby">
            <value name="X"><shadow type="math_angle"><field name="NUM">0</field></shadow></value>
            <value name="Y"><shadow type="math_angle"><field name="NUM">0</field></shadow></value>
            <value name="Z"><shadow type="math_angle"><field name="NUM">0</field></shadow></value>
        </block>
        <block type="motion_setcamerarotationorder"/>
        <block type="motion_setfov">
            <value name="FOV"><shadow type="math_number"><field name="NUM">53.13</field></shadow></value>
        </block>
        <block type="motion_lookat">
            <value name="X"><shadow type="math_number"><field name="NUM">0</field></shadow></value>
            <value name="Y"><shadow type="math_number"><field name="NUM">0</field></shadow></value>
            <value name="Z"><shadow type="math_number"><field name="NUM">480</field></shadow></value>
            <value name="CAMERAX"><shadow type="math_number"><field name="NUM">0</field></shadow></value>
            <value name="CAMERAY"><shadow type="math_number"><field name="NUM">0</field></shadow></value>
            <value name="CAMERAZ"><shadow type="math_number"><field name="NUM">0</field></shadow></value>
        </block>
        ${blockSeparator}
        <block type="motion_camerax"/>
        <block type="motion_cameray"/>
        <block type="motion_cameraz"/>
        <block type="motion_camerarotationx"/>
        <block type="motion_camerarotationy"/>
        <block type="motion_camerarotationz"/>
        <block type="motion_camerarotationorder"/>
        <block type="motion_fov"/>
        <block type="motion_focallength"/>
        ${categorySeparator}
    </category>
    `;
};

const xmlEscape = function (unsafe) {
    return unsafe.replace(/[<>&'"]/g, c => {
        switch (c) {
        case '<': return '&lt;';
        case '>': return '&gt;';
        case '&': return '&amp;';
        case '\'': return '&apos;';
        case '"': return '&quot;';
        }
    });
};

const events = function (colors) {
    return `
    <category name="%{BKY_CATEGORY_EVENTS}" id="events" colour="${colors.primary}" secondaryColour="${colors.tertiary}">
        <block type="event_initialize"/>
        <block type="event_renderframe"/>
        ${blockSeparator}
        <block type="event_whenbroadcastreceived">
        </block>
        <block type="event_broadcast">
            <value name="BROADCAST_INPUT">
                <shadow type="event_broadcast_menu"></shadow>
            </value>
        </block>
        <block type="event_broadcastandwait">
            <value name="BROADCAST_INPUT">
              <shadow type="event_broadcast_menu"></shadow>
            </value>
        </block>
        ${categorySeparator}
    </category>
    `;
};

const control = function (colors) {
    return `
    <category
        name="%{BKY_CATEGORY_CONTROL}"
        id="control"
        colour="${colors.primary}"
        secondaryColour="${colors.tertiary}">
        <block type="control_wait">
            <value name="DURATION">
                <shadow type="math_positive_number">
                    <field name="NUM">1</field>
                </shadow>
            </value>
        </block>
        <block type="control_repeat">
            <value name="TIMES">
                <shadow type="math_whole_number">
                    <field name="NUM">10</field>
                </shadow>
            </value>
        </block>
        <block id="forever" type="control_forever"/>
        ${blockSeparator}
        <block type="control_if"/>
        <block type="control_if_else"/>
        <block id="wait_until" type="control_wait_until"/>
        <block id="repeat_until" type="control_repeat_until"/>
        <block id="while" type="control_while"/>
        <block type="control_for_each">
            <value name="VALUE">
                <shadow type="math_number">
                    <field name="NUM">10</field>
                </shadow>
            </value>
        </block>
        <block type="control_stop"/>
        ${categorySeparator}
    </category>
    `;
};

const sensing = function (colors) {
    return `
    <category
        name="%{BKY_CATEGORY_SENSING}"
        id="sensing"
        colour="${colors.primary}"
        secondaryColour="${colors.tertiary}">
        <block id="timer" type="sensing_timer"/>
        <block type="sensing_settimeroffsetto">
            <value name="OFFSET">
                <shadow type="math_number">
                    <field name="NUM">0</field>
                </shadow>
            </value>
        </block>
        ${categorySeparator}
    </category>
    `;
};

const operators = function (isInitialSetup, colors) {
    const apple = translate('OPERATORS_JOIN_APPLE', 'apple');
    const banana = translate('OPERATORS_JOIN_BANANA', 'banana');
    const letter = translate('OPERATORS_LETTEROF_APPLE', 'a');
    return `
    <category
        name="%{BKY_CATEGORY_OPERATORS}"
        id="operators"
        colour="${colors.primary}"
        secondaryColour="${colors.tertiary}">
        <block type="operator_add">
            <value name="NUM1">
                <shadow type="math_number">
                    <field name="NUM"/>
                </shadow>
            </value>
            <value name="NUM2">
                <shadow type="math_number">
                    <field name="NUM"/>
                </shadow>
            </value>
        </block>
        <block type="operator_subtract">
            <value name="NUM1">
                <shadow type="math_number">
                    <field name="NUM"/>
                </shadow>
            </value>
            <value name="NUM2">
                <shadow type="math_number">
                    <field name="NUM"/>
                </shadow>
            </value>
        </block>
        <block type="operator_multiply">
            <value name="NUM1">
                <shadow type="math_number">
                    <field name="NUM"/>
                </shadow>
            </value>
            <value name="NUM2">
                <shadow type="math_number">
                    <field name="NUM"/>
                </shadow>
            </value>
        </block>
        <block type="operator_divide">
            <value name="NUM1">
                <shadow type="math_number">
                    <field name="NUM"/>
                </shadow>
            </value>
            <value name="NUM2">
                <shadow type="math_number">
                    <field name="NUM"/>
                </shadow>
            </value>
        </block>
        ${blockSeparator}
        <block type="operator_random">
            <value name="FROM">
                <shadow type="math_number">
                    <field name="NUM">1</field>
                </shadow>
            </value>
            <value name="TO">
                <shadow type="math_number">
                    <field name="NUM">10</field>
                </shadow>
            </value>
        </block>
        ${blockSeparator}
        <block type="operator_easing">
            <value name="V0"><shadow type="math_number"><field name="NUM">0</field></shadow></value>
            <value name="V1"><shadow type="math_number"><field name="NUM">100</field></shadow></value>
            <value name="T0"><shadow type="math_number"><field name="NUM">0</field></shadow></value>
            <value name="T1"><shadow type="math_number"><field name="NUM">1</field></shadow></value>
            <value name="POWER"><shadow type="math_number"><field name="NUM">2</field></shadow></value>
            <value name="SPEED"><shadow type="math_number"><field name="NUM">0</field></shadow></value>
        </block>
        ${blockSeparator}
        <block type="operator_gt">
            <value name="OPERAND1">
                <shadow type="text">
                    <field name="TEXT"/>
                </shadow>
            </value>
            <value name="OPERAND2">
                <shadow type="text">
                    <field name="TEXT">50</field>
                </shadow>
            </value>
        </block>
        <block type="operator_lt">
            <value name="OPERAND1">
                <shadow type="text">
                    <field name="TEXT"/>
                </shadow>
            </value>
            <value name="OPERAND2">
                <shadow type="text">
                    <field name="TEXT">50</field>
                </shadow>
            </value>
        </block>
        <block type="operator_le">
            <value name="OPERAND1">
                <shadow type="text">
                    <field name="TEXT"/>
                </shadow>
            </value>
            <value name="OPERAND2">
                <shadow type="text">
                    <field name="TEXT">50</field>
                </shadow>
            </value>
        </block>
        <block type="operator_ge">
            <value name="OPERAND1">
                <shadow type="text">
                    <field name="TEXT"/>
                </shadow>
            </value>
            <value name="OPERAND2">
                <shadow type="text">
                    <field name="TEXT">50</field>
                </shadow>
            </value>
        </block>
        <block type="operator_equals">
            <value name="OPERAND1">
                <shadow type="text">
                    <field name="TEXT"/>
                </shadow>
            </value>
            <value name="OPERAND2">
                <shadow type="text">
                    <field name="TEXT">50</field>
                </shadow>
            </value>
        </block>
        ${blockSeparator}
        <block type="operator_and"/>
        <block type="operator_or"/>
        <block type="operator_not"/>
        ${blockSeparator}
        ${isInitialSetup ? '' : `
            <block type="operator_join">
                <value name="STRING1">
                    <shadow type="text">
                        <field name="TEXT">${apple} </field>
                    </shadow>
                </value>
                <value name="STRING2">
                    <shadow type="text">
                        <field name="TEXT">${banana}</field>
                    </shadow>
                </value>
            </block>
            <block type="operator_letter_of">
                <value name="LETTER">
                    <shadow type="math_whole_number">
                        <field name="NUM">1</field>
                    </shadow>
                </value>
                <value name="STRING">
                    <shadow type="text">
                        <field name="TEXT">${apple}</field>
                    </shadow>
                </value>
            </block>
            <block type="operator_letters_of">
                <value name="FROM">
                    <shadow type="math_whole_number">
                        <field name="NUM">1</field>
                    </shadow>
                </value>
                <value name="TO">
                    <shadow type="math_whole_number">
                        <field name="NUM">3</field>
                    </shadow>
                </value>
                <value name="STRING">
                    <shadow type="text">
                        <field name="TEXT">${apple}</field>
                    </shadow>
                </value>
            </block>
            <block type="operator_length">
                <value name="STRING">
                    <shadow type="text">
                        <field name="TEXT">${apple}</field>
                    </shadow>
                </value>
            </block>
            <block type="operator_contains" id="operator_contains">
              <value name="STRING1">
                <shadow type="text">
                  <field name="TEXT">${apple}</field>
                </shadow>
              </value>
              <value name="STRING2">
                <shadow type="text">
                  <field name="TEXT">${letter}</field>
                </shadow>
              </value>
            </block>
        `}
        ${blockSeparator}
        <block type="operator_mod">
            <value name="NUM1">
                <shadow type="math_number">
                    <field name="NUM"/>
                </shadow>
            </value>
            <value name="NUM2">
                <shadow type="math_number">
                    <field name="NUM"/>
                </shadow>
            </value>
        </block>
        <block type="operator_power">
            <value name="NUM1">
                <shadow type="math_number">
                    <field name="NUM"/>
                </shadow>
            </value>
            <value name="NUM2">
                <shadow type="math_number">
                    <field name="NUM"/>
                </shadow>
            </value>
        </block>
        <block type="operator_round">
            <value name="NUM">
                <shadow type="math_number">
                    <field name="NUM"/>
                </shadow>
            </value>
        </block>
        ${blockSeparator}
        <block type="operator_mathop">
            <value name="NUM">
                <shadow type="math_number">
                    <field name="NUM"/>
                </shadow>
            </value>
        </block>
        ${categorySeparator}
    </category>
    `;
};

const variables = function (colors) {
    return `
    <category
        name="%{BKY_CATEGORY_VARIABLES}"
        id="variables"
        colour="${colors.primary}"
        secondaryColour="${colors.tertiary}"
        custom="VARIABLE">
    </category>
    `;
};

const myBlocks = function (colors) {
    return `
    <category
        name="%{BKY_CATEGORY_MYBLOCKS}"
        id="myBlocks"
        colour="${colors.primary}"
        secondaryColour="${colors.tertiary}"
        custom="PROCEDURE">
    </category>
    `;
};

const proceduralShapeBlocks = function () {
    const number = (name, value) => (
        `<value name="${name}"><shadow type="math_number"><field name="NUM">${value}</field></shadow></value>`
    );
    const appearance = (timeStart = 0, timeEnd = 'Infinity') => (`
        ${number('T1', timeStart)}${number('T2', timeEnd)}
        <value name="COLOR"><shadow type="colour_picker"><field name="COLOUR">#ffffff</field></shadow></value>
        ${number('OPACITY', 100)}
    `);
    const transform = () => (`
        ${number('PX', 0)}${number('PY', 0)}${number('PZ', 480)}
        ${number('RX', 0)}${number('RY', 0)}${number('RZ', 0)}
        ${number('SX', 1)}${number('SY', 1)}${number('SZ', 1)}
    `);
    return [
        `
        <block type="objects_shape">
            <field name="SHAPE">polygon</field>
            ${number('N', 6)}
            ${number('RATIO', 0.5)}
            ${transform()}
            ${number('INNER', 50)}${number('OUTER', 100)}
            ${number('WIDTH', 100)}${number('HEIGHT', 100)}
            ${appearance()}
        </block>
        `,
        `
        <block type="objects_arc">
            ${transform()}
            ${number('INNER', 50)}${number('OUTER', 100)}
            ${number('START', 0)}${number('END', 360)}
            ${number('WIDTH', 100)}${number('HEIGHT', 100)}
            ${appearance()}
        </block>
        `,
        `
        <block type="objects_circularSegment">
            ${transform()}
            ${number('OUTER', 100)}
            ${number('START', 0)}${number('END', 360)}
            ${number('WIDTH', 100)}${number('HEIGHT', 100)}
            ${appearance()}
        </block>
        `,
        `
        <block type="objects_line">
            ${number('P1X', 0)}${number('P1Y', 0)}${number('P1Z', 480)}
            ${number('P2X', 100)}${number('P2Y', 100)}${number('P2Z', 480)}
            ${number('THICKNESS', 5)}
            ${appearance()}
        </block>
        `
    ];
};

const lightBlocks = function () {
    const number = (name, value) => (
        `<value name="${name}"><shadow type="math_number"><field name="NUM">${value}</field></shadow></value>`
    );
    const vector = (prefix, [x, y, z]) => (
        `${number(`${prefix}X`, x)}${number(`${prefix}Y`, y)}${number(`${prefix}Z`, z)}`
    );
    const light = intensity => (`
        <value name="COLOR"><shadow type="colour_picker"><field name="COLOUR">#ffffff</field></shadow></value>
        ${number('INTENSITY', intensity)}
    `);
    // Lights point at where a layer is by default.
    const target = vector('T', [0, 0, 480]);
    return `
        <block type="objects_ambientLight">
            ${light(30)}
        </block>
        <block type="objects_directionalLight">
            ${vector('P', [-200, 300, 100])}
            ${target}
            ${light(100)}${number('SHADOW', 0)}
        </block>
        <block type="objects_pointLight">
            ${vector('P', [150, 150, 300])}
            ${number('RADIUS', 0)}
            ${light(100)}${number('SHADOW', 0)}
        </block>
        <block type="objects_spotLight">
            ${vector('P', [0, 250, 200])}
            ${target}
            ${number('ANGLE', 40)}${number('SOFTNESS', 50)}${number('RADIUS', 0)}
            ${light(100)}${number('SHADOW', 0)}
        </block>
        <block type="objects_clearLights"/>
    `;
};

const objectsCategoryColours = {colour: '#4968D4', secondaryColour: '#334A99'};

const objects = function (costumeName, locale) {
    const number = (name, value) => (
        `<value name="${name}"><shadow type="math_number"><field name="NUM">${value}</field></shadow></value>`
    );
    const text = (name, value) => (
        `<value name="${name}"><shadow type="text"><field name="TEXT">${xmlEscape(value)}</field></shadow></value>`
    );
    return `
    <category name="${localize(locale, 'Objects', 'レイヤー')}" id="objects"
        colour="${objectsCategoryColours.colour}" secondaryColour="${objectsCategoryColours.secondaryColour}">
        <block type="objects_clear"/>
        <block type="objects_drawSprite"/>
        <block type="objects_draw">
            <field name="SOURCE">costume</field>
            <value name="ASSET">
                <shadow type="objects_menu_media">
                    <field name="ASSET">${costumeName ? `costume:${costumeName}` : ''}</field>
                </shadow>
            </value>
            <value name="TEXT"><shadow type="text"><field name="TEXT">Hello!</field></shadow></value>
            ${number('ITALIC', 0)}
            <value name="COLOR"><shadow type="colour_picker"><field name="COLOUR">#000000</field></shadow></value>
            ${number('FRAME', 1)}
            ${number('SPEED', 1)}${number('VOLUME', 100)}
            ${number('PX', 0)}${number('PY', 0)}${number('PZ', 480)}
            ${number('RX', 0)}${number('RY', 0)}${number('RZ', 0)}
            ${number('SX', 1)}${number('SY', 1)}${number('SZ', 1)}
            ${number('SIZE', 100)}
            ${number('WIDTH', 100)}${number('HEIGHT', 100)}
            ${number('T1', 0)}${number('T2', 'Infinity')}
        </block>
        ${proceduralShapeBlocks().join('\n')}
        ${lightBlocks()}
        <block type="objects_grouping"/>
        <block type="objects_scene"/>
        <block type="objects_bake"/>
        <block type="objects_transform">
            ${number('PX', 0)}${number('PY', 0)}${number('PZ', 0)}
            ${number('AX', 0)}${number('AY', 0)}${number('AZ', 0)}
            ${number('RX', 0)}${number('RY', 0)}${number('RZ', 0)}
            ${number('SX', 1)}${number('SY', 1)}${number('SZ', 1)}
        </block>
        <block type="objects_localTime">
            <field name="MODE">posterize</field>${text('A', '12')}${number('B', 0)}
        </block>
        <block type="objects_motionBlur">${number('ANGLE', 180)}${number('PHASE', -90)}${number('SAMPLES', 8)}</block>
        <block type="objects_echo">
            ${number('COUNT', 4)}${number('INTERVAL', -0.05)}${number('DECAY', 0.5)}
            <field name="MODE">composite in back</field>
        </block>
        <block type="objects_composite">
            ${number('OPACITY', 100)}<field name="BLEND">normal</field>
        </block>
        <block type="objects_timeWithin">${number('T1', 0)}${number('T2', 1)}</block>
        <block type="objects_keyframeTime">${number('ID', 1)}</block>
        <block type="objects_pass">
            ${text('POINTS', '')}
            <field name="COMPONENT">x</field>${number('TIME', 0)}
        </block>
        <sep gap="36"/>
    </category>
    `;
};

const extraTurboWarpBlocks = `
<block type="argument_reporter_boolean"><field name="VALUE">is compiled?</field></block>
<block type="argument_reporter_boolean"><field name="VALUE">is TurboWarp?</field></block>
`;

const xmlOpen = '<xml style="display: none">';
const xmlClose = '</xml>';

/**
 * The toolbox: the built-in categories in Shading's order, the plugins' categories, then the other extensions.
 * @param {object} [options] What the blocks in the toolbox start with.
 * @param {boolean} [options.isInitialSetup] Whether scratch-blocks has not loaded yet. Blocks with localized default
 * values are left out then. (LLK/scratch-gui#5445)
 * @param {Array<{id: string, xml: string}>} [options.categories] Categories of the extensions, `xml` being the whole
 * `<category>` element. One with the id of a built-in category replaces it.
 * @param {string} [options.costumeName] Name of the costume the draw block shows.
 * @param {object} [options.colors] Block colors of the theme.
 * @param {string} [options.locale] The active UI locale.
 * @param {Function} [options.filterObjectsXML] Applies the plugins' toolbox filters to the Objects category.
 * @param {Array<{id: string, xml: string}>} [options.pluginCategories] One category per plugin with the blocks it adds
 * to the built-in categories, shown after them.
 * @returns {string} A ScratchBlocks-style XML document for the contents of the toolbox.
 */
const makeToolboxXML = ({
    isInitialSetup = false,
    categories = [],
    costumeName = '',
    colors = defaultBlockColors,
    locale = 'en',
    filterObjectsXML = xml => xml,
    pluginCategories = []
} = {}) => {
    const gap = categorySeparator;
    const categoriesXML = categories.slice();
    const moveCategory = categoryId => {
        const index = categoriesXML.findIndex(categoryInfo => categoryInfo.id === categoryId);
        if (index >= 0) {
            // remove the category from categoriesXML and return its XML
            const [categoryInfo] = categoriesXML.splice(index, 1);
            return categoryInfo.xml;
        }
        // return `undefined`
    };
    const motionXML = moveCategory('motion') || motion(colors.motion, locale);
    // Looks blocks remain registered so existing projects can load, but the
    // category is intentionally hidden from the Movie toolbox.
    moveCategory('looks');
    const objectsCategory = moveCategory('objects');
    // The Objects category is written here rather than generated; plugin toolbox filters run on the result. Blocks
    // that plugins add to it are in the plugins' own categories.
    const objectsXML = objectsCategory ? filterObjectsXML(objects(xmlEscape(costumeName), locale)) : null;
    const penFXXML = moveCategory('penfx');
    // Sounds are played by the layer block (objects_draw), so the Sound category is not shown. Its blocks stay
    // registered so existing projects load.
    moveCategory('sound');
    const eventsXML = moveCategory('event') || events(colors.event);
    const simulationXML = moveCategory('simulation');
    const controlXML = moveCategory('control') || control(colors.control);
    const sensingXML = moveCategory('sensing') || sensing(colors.sensing);
    const operatorsXML = moveCategory('operators') || operators(isInitialSetup, colors.operators);
    const variablesXML = moveCategory('data') || variables(colors.data);
    const myBlocksXML = moveCategory('procedures') || myBlocks(colors.more);

    // Always display TurboWarp blocks as the first extension, if it exists,
    // and also add an "is compiled?" block to the top.
    let turbowarpXML = moveCategory('tw');
    if (turbowarpXML && !turbowarpXML.includes(extraTurboWarpBlocks)) {
        turbowarpXML = turbowarpXML.replace('<block', `${extraTurboWarpBlocks}<block`);
    }

    const everything = [
        xmlOpen,
        ...(objectsXML ? [objectsXML, gap] : []),
        ...(penFXXML ? [penFXXML, gap] : []),
        motionXML, gap,
        eventsXML, gap,
        ...(simulationXML ? [simulationXML, gap] : []),
        controlXML, gap,
        sensingXML, gap,
        operatorsXML, gap,
        variablesXML, gap,
        myBlocksXML, gap
    ];

    for (const pluginCategory of pluginCategories) {
        everything.push(pluginCategory.xml, gap);
    }

    if (turbowarpXML) {
        everything.push(gap, turbowarpXML);
    }

    for (const extensionCategory of categoriesXML) {
        everything.push(gap, extensionCategory.xml);
    }

    everything.push(xmlClose);
    return everything.join('\n');
};

export {objectsCategoryColours};
export default makeToolboxXML;
