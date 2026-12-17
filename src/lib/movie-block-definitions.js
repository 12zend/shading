// ScratchBlocks definitions of the blocks Shading adds to the built-in categories. Objects blocks are in
// object-blocks-ui.js; Pen blocks of old projects are in legacy-drawing-blocks.js. Opcodes are saved in projects, so
// they never change, even where the wording did.

const EASING_TYPES = [
    'PowerIn', 'PowerOut', 'PowerInOut',
    'CircIn', 'CircOut', 'CircInOut',
    'ExpoIn', 'ExpoOut', 'ExpoInOut'
];
const ROTATION_ORDERS = ['XYZ', 'XZY', 'YXZ', 'YZX', 'ZXY', 'ZYX'];

const sameLabels = values => values.map(value => [value, value]);
const dropdown = (name, options) => ({type: 'field_dropdown', name, options});

/**
 * @param {object} ScratchBlocks scratch-blocks.
 * @param {function(string, string): string} translate Picks the English or the Japanese text.
 * @param {object} menus Dropdown options: {sounds}, a function ScratchBlocks calls when the menu opens.
 */
const installMovieBlockDefinitions = (ScratchBlocks, translate, menus) => {
    /**
     * Define blocks of one category.
     * @param {string} category Key of ScratchBlocks.Categories.
     * @param {string} colours Colour extension.
     * @param {string} shape Shape extension.
     * @param {object} blocks {opcode: [message, ...args]}. An argument is the name of a value input, or a whole
     * ScratchBlocks argument such as a dropdown.
     */
    const define = (category, colours, shape, blocks) => {
        for (const opcode of Object.keys(blocks)) {
            const [message, ...args] = blocks[opcode];
            ScratchBlocks.Blocks[opcode] = {
                init: function () {
                    this.jsonInit({
                        message0: message,
                        args0: args.map(arg => (typeof arg === 'string' ? {type: 'input_value', name: arg} : arg)),
                        category: ScratchBlocks.Categories[category],
                        extensions: [colours, shape]
                    });
                }
            };
        }
    };

    define('event', 'colours_event', 'shape_hat', {
        event_initialize: [translate('initialize', '初期化する')],
        event_renderframe: [translate('render frame', 'フレームを描画する')]
    });

    define('sensing', 'colours_sensing', 'shape_statement', {
        sensing_settimeroffsetto: ['set timer offset to %1', 'OFFSET']
    });

    define('sound', 'colours_sounds', 'shape_statement', {
        sound_playatframe: ['play sound at %1 frame: %2', 'SOUND_MENU', 'FRAME'],
        sound_playattime: [
            translate(
                'play sound at %1 time: %2 ~ %3 speed: %4 volume: %5',
                '音声 %1 を %2 から %3 まで %4 倍速で %5 の音量で鳴らす'
            ),
            'SOUND_MENU', 'T1', 'T2', 'SPEED', 'VOLUME'
        ]
    });

    define('operators', 'colours_operators', 'output_number', {
        operator_easing: [
            'easing type: %1 value: %2 ~ %3 time: %4 ~ %5 power: %6 speed: %7',
            dropdown('TYPE', sameLabels(EASING_TYPES)), 'V0', 'V1', 'T0', 'T1', 'POWER', 'SPEED'
        ],
        operator_power: ['%1 ^ %2', 'NUM1', 'NUM2']
    });
    define('operators', 'colours_operators', 'output_boolean', {
        operator_le: ['%1 ≤ %2', 'OPERAND1', 'OPERAND2'],
        operator_ge: ['%1 ≥ %2', 'OPERAND1', 'OPERAND2']
    });
    define('operators', 'colours_operators', 'output_string', {
        operator_letters_of: [
            translate('letters %1 to %2 of %3', '%3 の %1 番目から %2 番目の文字'), 'FROM', 'TO', 'STRING'
        ]
    });

    const rotationOrder = dropdown('ORDER', sameLabels(ROTATION_ORDERS));
    define('motion', 'colours_motion', 'shape_statement', {
        motion_gotoxyz: [translate('go to x: %1 y: %2 z: %3', 'x: %1 y: %2 z: %3 に移動する'), 'X', 'Y', 'Z'],
        motion_gotoxyz_nocamera: [
            translate('go to (not camera) x: %1 y: %2 z: %3', '(カメラを除く) x: %1 y: %2 z: %3 に移動する'),
            'X', 'Y', 'Z'
        ],
        motion_setrotation: [
            translate('set rotation x: %1 y: %2 z: %3', '向きを x: %1 y: %2 z: %3 にする'), 'X', 'Y', 'Z'
        ],
        motion_setscale: [
            translate('set scale to x: %1 y: %2 z: %3', '大きさを x: %1 y: %2 z: %3 にする'), 'X', 'Y', 'Z'
        ],
        motion_changerotationby: [
            translate('change rotation by x: %1 y: %2 z: %3', '向きを x: %1 y: %2 z: %3 ずつ変える'), 'X', 'Y', 'Z'
        ],
        motion_setrotationorder: [translate('set rotation order to %1', '回転順を %1 にする'), rotationOrder],
        motion_changezby: [translate('change z by %1', 'zを %1 ずつ変える'), 'DZ'],
        motion_setz: [translate('set z to %1', 'zを %1 にする'), 'Z'],
        motion_setcamerato: [
            translate('set camera to x: %1 y: %2 z: %3', 'カメラを x: %1 y: %2 z: %3 にする'), 'X', 'Y', 'Z'
        ],
        motion_setcamerarotation: [
            translate('set camera rotation to x: %1 y: %2 z: %3', 'カメラの向きを x: %1 y: %2 z: %3 にする'),
            'X', 'Y', 'Z'
        ],
        motion_changecamerarotationby: [
            translate('change camera rotation by x: %1 y: %2 z: %3', 'カメラの向きを x: %1 y: %2 z: %3 ずつ変える'),
            'X', 'Y', 'Z'
        ],
        motion_setcamerarotationorder: [
            translate('set camera rotation order to %1', 'カメラの回転順を %1 にする'), rotationOrder
        ],
        // Like the other camera blocks this sets a state: later draws are seen through the camera, or through the
        // default view while it is off.
        motion_setcameraenabled: [
            translate('camera %1', 'カメラ %1'),
            dropdown('STATE', [[translate('on', 'オン'), 'on'], [translate('off', 'オフ'), 'off']])
        ],
        motion_setfov: [translate('set FOV to %1', '画角を %1 にする'), 'FOV'],
        motion_lookat: [
            translate(
                'look at x: %1 y: %2 z: %3 from camera x: %4 y: %5 z: %6',
                'x: %1 y: %2 z: %3 を カメラ x: %4 y: %5 z: %6 から見る'
            ),
            'X', 'Y', 'Z', 'CAMERAX', 'CAMERAY', 'CAMERAZ'
        ]
    });
    for (const axis of ['x', 'y', 'z']) {
        define('motion', 'colours_motion', 'shape_statement', {
            [`motion_setcamera${axis}`]: [
                translate(`set camera ${axis} to %1`, `カメラの${axis}を %1 にする`), axis.toUpperCase()
            ],
            [`motion_changecamera${axis}by`]: [
                translate(`change camera ${axis} by %1`, `カメラの${axis}を %1 ずつ変える`), axis.toUpperCase()
            ]
        });
    }
    define('motion', 'colours_motion', 'output_number', {
        motion_zposition: [translate('z position', 'z座標')],
        motion_rotationx: [translate('rotation x', '向きx')],
        motion_rotationy: [translate('rotation y', '向きy')],
        motion_rotationz: [translate('rotation z', '向きz')],
        motion_camerax: [translate('camera x', 'カメラのx座標')],
        motion_cameray: [translate('camera y', 'カメラのy座標')],
        motion_cameraz: [translate('camera z', 'カメラのz座標')],
        motion_camerarotationx: [translate('camera rotation x', 'カメラの向きx')],
        motion_camerarotationy: [translate('camera rotation y', 'カメラの向きy')],
        motion_camerarotationz: [translate('camera rotation z', 'カメラの向きz')],
        motion_fov: [translate('FOV', '画角')],
        motion_focallength: [translate('focal length', '焦点距離')]
    });
    define('motion', 'colours_motion', 'output_string', {
        motion_rotationorder: [translate('rotation order', '回転順')],
        motion_camerarotationorder: [translate('camera rotation order', 'カメラの回転順')]
    });

    const effectName = (id, fallback) => ScratchBlocks.ScratchMsgs.translate(id, fallback);
    const graphicEffect = dropdown('EFFECT', [
        [effectName('LOOKS_EFFECT_COLOR', 'color'), 'COLOR'],
        [effectName('LOOKS_EFFECT_FISHEYE', 'fisheye'), 'FISHEYE'],
        ['gaussian blur', 'GAUSSIANBLUR'],
        ['lens blur', 'LENSBLUR'],
        ['radial blur', 'RADIALBLUR'],
        ['directional blur', 'DIRECTIONALBLUR'],
        [effectName('LOOKS_EFFECT_WHIRL', 'whirl'), 'WHIRL'],
        [effectName('LOOKS_EFFECT_PIXELATE', 'pixelate'), 'PIXELATE'],
        [effectName('LOOKS_EFFECT_MOSAIC', 'mosaic'), 'MOSAIC'],
        [effectName('LOOKS_EFFECT_BRIGHTNESS', 'brightness'), 'BRIGHTNESS'],
        [effectName('LOOKS_EFFECT_GHOST', 'ghost'), 'GHOST']
    ]);
    define('looks', 'colours_looks', 'shape_statement', {
        looks_changeeffectby: [ScratchBlocks.Msg.LOOKS_CHANGEEFFECTBY, graphicEffect, 'CHANGE'],
        looks_seteffectto: [ScratchBlocks.Msg.LOOKS_SETEFFECTTO, graphicEffect, 'VALUE'],
        looks_setwidthto: ['set width to %1 %', 'WIDTH'],
        looks_setheightto: ['set height to %1 %', 'HEIGHT'],
        looks_settextfont: ['set text font: %1 text: %2', 'FONT', 'TEXT'],

        looks_switchvideoto: ['switch video to %1', 'VIDEO'],
        looks_rendervideo: ['render video %1 at frame %2', 'VIDEO', 'FRAME'],
        looks_setvideoframeto: ['set video frame to %1', 'FRAME'],
        looks_changevideoframeby: ['change video frame by %1', 'FRAME'],

        looks_clearscene: ['clear scene'],
        looks_rendermodel: ['render model %1', 'MODEL'],
        // Old projects keep their opcode, but show the current wording.
        looks_switchmodelto: ['render model %1', 'MODEL'],
        looks_setmodelframeto: ['set model frame to %1', 'FRAME'],

        looks_addmaterial: ['add material %1', 'MATERIAL'],
        looks_clearmaterial: ['clear material'],
        looks_setalbedofromcolor: ['set albedo %1 from color: %2', 'MATERIAL', 'COLOR'],
        looks_setalbedofromtexture: ['set albedo %1 from texture: %2', 'MATERIAL', 'TEXTURE'],
        looks_setemissionfromcolor: ['set emission %1 from color: %2', 'MATERIAL', 'COLOR'],
        looks_setemissionfromtexture: ['set emission %1 from texture: %2', 'MATERIAL', 'TEXTURE'],
        looks_setdisplacementmap: ['set displacement map %1 texture: %2', 'MATERIAL', 'TEXTURE'],
        looks_setnormalmap: ['set normal map %1 texture: %2', 'MATERIAL', 'TEXTURE'],
        looks_setroughmap: ['set rough map %1 texture: %2', 'MATERIAL', 'TEXTURE'],

        // Frame-by-frame export, replaced by exporting the timeline.
        looks_addrenderingframe: ['add rendering frame'],
        looks_clearrenderingframe: ['clear rendering frame'],
        looks_exportrenderingmp4: [
            'export rendering mp4 %1 framerate: %2', dropdown('SOUND', menus.sounds), 'FRAMERATE'
        ],

        looks_turbulentdisplace: [
            'turbulent displace amount: %1 size: %2 complexity: %3 evolution: %4',
            'AMOUNT', 'SIZE', 'COMPLEXITY', 'EVOLUTION'
        ],
        looks_posterize: ['posterize value: %1', 'VALUE'],
        looks_rgbshift: [
            'rgb shift value: %1 dir: %2 color: %3',
            'VALUE', 'DIR', dropdown('COLOR', sameLabels(['RG', 'GB', 'BR']))
        ],
        looks_edgedetection: ['edge detection value: %1', 'VALUE'],
        looks_circularripple: [
            'circular ripple frequency: %1 value: %2 offset: %3', 'FREQUENCY', 'VALUE', 'OFFSET'
        ],
        looks_pixelstretch: [
            'pixel stretch offset: %1 smoothness: %2 falloff: %3 transform x: %4 % y: %5 % radius: %6 angle: %7',
            'OFFSET', 'SMOOTHNESS', 'FALLOFF', 'X', 'Y', 'RADIUS', 'ANGLE'
        ],
        looks_bloom: ['bloom threshold: %1 blur: %2 value: %3', 'THRESHOLD', 'BLUR', 'VALUE'],
        looks_displacementmap: [
            'displacement map costume: %1 type: %2 value: %3',
            'COSTUME', dropdown('TYPE', sameLabels(['x', 'y', 'size', 'dir'])), 'VALUE'
        ],
        looks_effectweight: ['effect weight costume: %1', 'COSTUME']
    });

    for (const type of ['wall', 'floor', 'box']) {
        ScratchBlocks.Blocks[`looks_render${type}`] = {
            init: function () {
                const inputs = names => names.map(name => ({type: 'input_value', name}));
                this.jsonInit({
                    message0: `render ${type} x: %1 y: %2 z: %3 ~ x: %4 y: %5 z: %6`,
                    args0: inputs(['X1', 'Y1', 'Z1', 'X2', 'Y2', 'Z2']),
                    message1: 'uv: u: %1 v: %2 ~ u: %3 v: %4',
                    args1: inputs(['U1', 'V1', 'U2', 'V2']),
                    message2: 'material: %1',
                    args2: inputs(['MATERIAL']),
                    category: ScratchBlocks.Categories.looks,
                    extensions: ['colours_looks', 'shape_statement']
                });
            }
        };
    }
};

export default installMovieBlockDefinitions;
