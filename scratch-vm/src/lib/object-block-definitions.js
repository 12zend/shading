import ArgumentType from '../extension-support/argument-type';
import BlockType from '../extension-support/block-type';

import {LOCAL_TIME_MODES} from './object-animation';

// How the Objects (`layer`) blocks look: opcodes, texts, arguments and menus. object-blocks.js runs them.
// Saved projects hold the opcodes, argument names and menu values, so those never change.

const SHAPE_TYPES = ['polygon', 'star', 'curved star', 'flower'];
const BLEND_MODES = ['normal', 'add', 'mul', 'screen', 'overlay', 'darken', 'lighten', 'color dodge'];
const ECHO_MODES = ['composite in back', 'composite in front', 'add', 'max'];

const numberArgument = defaultValue => ({type: ArgumentType.NUMBER, defaultValue});

const POSITION_ARGUMENTS = {PX: numberArgument(0), PY: numberArgument(0), PZ: numberArgument(480)};
const ROTATION_ARGUMENTS = {RX: numberArgument(0), RY: numberArgument(0), RZ: numberArgument(0)};
const SCALE_ARGUMENTS = {SX: numberArgument(1), SY: numberArgument(1), SZ: numberArgument(1)};
// Lights point at where a layer is by default.
const LIGHT_TARGET_ARGUMENTS = {TX: numberArgument(0), TY: numberArgument(0), TZ: numberArgument(480)};
const lightArguments = intensity => ({
    COLOR: {type: ArgumentType.COLOR, defaultValue: '#ffffff'},
    INTENSITY: numberArgument(intensity)
});
const TIME_RANGE_ARGUMENTS = {T1: numberArgument(0), T2: numberArgument(Infinity)};

/**
 * @param {function(string, string): string} translate picks the English or Japanese text.
 * @returns {Array<object>} blocks in the getInfo() format.
 */
const getObjectBlockDefinitions = translate => [
    {
        opcode: 'clear',
        blockType: BlockType.COMMAND,
        text: translate('erase all', 'すべて消す')
    },
    {
        opcode: 'drawSprite',
        blockType: BlockType.COMMAND,
        text: translate('draw current sprite', '現在のスプライトを描画')
    },
    {
        opcode: 'draw',
        blockType: BlockType.COMMAND,
        text: translate('layer [ASSET]', 'レイヤー [ASSET]'),
        arguments: {
            SOURCE: {type: ArgumentType.STRING, defaultValue: 'costume'},
            ASSET: {type: ArgumentType.STRING, defaultValue: ''},
            TEXT: {type: ArgumentType.STRING, defaultValue: 'Hello!'},
            ITALIC: numberArgument(0),
            COLOR: {type: ArgumentType.COLOR, defaultValue: '#000000'},
            VIDEO_MODE: {type: ArgumentType.STRING, defaultValue: 'sequence'},
            FRAME: numberArgument(1),
            SPEED: numberArgument(1),
            VOLUME: numberArgument(100),
            ...POSITION_ARGUMENTS,
            ...ROTATION_ARGUMENTS,
            ...SCALE_ARGUMENTS,
            SIZE: numberArgument(100),
            WIDTH: numberArgument(100),
            HEIGHT: numberArgument(100),
            ...TIME_RANGE_ARGUMENTS
        }
    },
    {
        opcode: 'shape',
        blockType: BlockType.COMMAND,
        text: translate(
            `shape [SHAPE] n: [N] ratio: [RATIO] position x: [PX] y: [PY] z: [PZ] ` +
                    'rotation x: [RX] y: [RY] z: [RZ] scale x: [SX] y: [SY] z: [SZ] ' +
                    'radius: [INNER] [OUTER] width: [WIDTH] height: [HEIGHT] time: [T1] ~ [T2] ' +
                    'color: [COLOR] opacity: [OPACITY] %',
            `形状 [SHAPE] n: [N] ratio: [RATIO] position x: [PX] y: [PY] z: [PZ] ` +
                    'rotation x: [RX] y: [RY] z: [RZ] scale x: [SX] y: [SY] z: [SZ] ' +
                    'radius: [INNER] [OUTER] width: [WIDTH] height: [HEIGHT] time: [T1] ~ [T2] ' +
                    'color: [COLOR] opacity: [OPACITY] %'
        ),
        arguments: {
            SHAPE: {type: ArgumentType.STRING, menu: 'shapeType', defaultValue: 'polygon'},
            N: numberArgument(6),
            RATIO: numberArgument(0.5),
            ...POSITION_ARGUMENTS,
            ...ROTATION_ARGUMENTS,
            ...SCALE_ARGUMENTS,
            INNER: numberArgument(50),
            OUTER: numberArgument(100),
            WIDTH: numberArgument(100),
            HEIGHT: numberArgument(100),
            COLOR: {type: ArgumentType.COLOR, defaultValue: '#ffffff'},
            OPACITY: numberArgument(100),
            ...TIME_RANGE_ARGUMENTS
        }
    },
    {
        opcode: 'arc',
        blockType: BlockType.COMMAND,
        text: translate(
            `arc position x: [PX] y: [PY] z: [PZ] ` +
                    'rotation x: [RX] y: [RY] z: [RZ] scale x: [SX] y: [SY] z: [SZ] ' +
                    'radius: [INNER] [OUTER] angle: [START] [END] width: [WIDTH] height: [HEIGHT] ' +
                    'time: [T1] ~ [T2] color: [COLOR] opacity: [OPACITY] %',
            `円弧 position x: [PX] y: [PY] z: [PZ] ` +
                    'rotation x: [RX] y: [RY] z: [RZ] scale x: [SX] y: [SY] z: [SZ] ' +
                    'radius: [INNER] [OUTER] angle: [START] [END] width: [WIDTH] height: [HEIGHT] ' +
                    'time: [T1] ~ [T2] color: [COLOR] opacity: [OPACITY] %'
        ),
        arguments: {
            ...POSITION_ARGUMENTS,
            ...ROTATION_ARGUMENTS,
            ...SCALE_ARGUMENTS,
            INNER: numberArgument(50),
            OUTER: numberArgument(100),
            START: numberArgument(0),
            END: numberArgument(360),
            WIDTH: numberArgument(100),
            HEIGHT: numberArgument(100),
            COLOR: {type: ArgumentType.COLOR, defaultValue: '#ffffff'},
            OPACITY: numberArgument(100),
            ...TIME_RANGE_ARGUMENTS
        }
    },
    {
        opcode: 'circularSegment',
        blockType: BlockType.COMMAND,
        text: translate(
            `circular segment position x: [PX] y: [PY] z: [PZ] ` +
                    'rotation x: [RX] y: [RY] z: [RZ] scale x: [SX] y: [SY] z: [SZ] ' +
                    'size: [OUTER] angle: [START] [END] width: [WIDTH] height: [HEIGHT] ' +
                    'time: [T1] ~ [T2] color: [COLOR] opacity: [OPACITY] %',
            `弓形 position x: [PX] y: [PY] z: [PZ] ` +
                    'rotation x: [RX] y: [RY] z: [RZ] scale x: [SX] y: [SY] z: [SZ] ' +
                    'size: [OUTER] angle: [START] [END] width: [WIDTH] height: [HEIGHT] ' +
                    'time: [T1] ~ [T2] color: [COLOR] opacity: [OPACITY] %'
        ),
        arguments: {
            ...POSITION_ARGUMENTS,
            ...ROTATION_ARGUMENTS,
            ...SCALE_ARGUMENTS,
            OUTER: numberArgument(100),
            START: numberArgument(0),
            END: numberArgument(360),
            WIDTH: numberArgument(100),
            HEIGHT: numberArgument(100),
            COLOR: {type: ArgumentType.COLOR, defaultValue: '#ffffff'},
            OPACITY: numberArgument(100),
            ...TIME_RANGE_ARGUMENTS
        }
    },
    {
        opcode: 'line',
        blockType: BlockType.COMMAND,
        text: 'line position1 x: [P1X] y: [P1Y] z: [P1Z] ' +
                'position2 x: [P2X] y: [P2Y] z: [P2Z] thickness: [THICKNESS] ' +
                'time: [T1] ~ [T2] color: [COLOR] opacity: [OPACITY] %',
        arguments: {
            P1X: numberArgument(0),
            P1Y: numberArgument(0),
            P1Z: numberArgument(480),
            P2X: numberArgument(100),
            P2Y: numberArgument(100),
            P2Z: numberArgument(480),
            THICKNESS: numberArgument(5),
            COLOR: {type: ArgumentType.COLOR, defaultValue: '#ffffff'},
            OPACITY: numberArgument(100),
            ...TIME_RANGE_ARGUMENTS
        }
    },
    {
        opcode: 'ambientLight',
        blockType: BlockType.COMMAND,
        text: translate(
            'ambient light color: [COLOR] intensity: [INTENSITY] %',
            '環境光 color: [COLOR] intensity: [INTENSITY] %'
        ),
        arguments: lightArguments(30)
    },
    {
        opcode: 'directionalLight',
        blockType: BlockType.COMMAND,
        text: translate(
            'directional light position x: [PX] y: [PY] z: [PZ] target x: [TX] y: [TY] z: [TZ] ' +
                    'color: [COLOR] intensity: [INTENSITY] % shadow: [SHADOW] %',
            '平行光源 position x: [PX] y: [PY] z: [PZ] target x: [TX] y: [TY] z: [TZ] ' +
                    'color: [COLOR] intensity: [INTENSITY] % shadow: [SHADOW] %'
        ),
        arguments: {
            PX: numberArgument(-200),
            PY: numberArgument(300),
            PZ: numberArgument(100),
            ...LIGHT_TARGET_ARGUMENTS,
            ...lightArguments(100),
            SHADOW: numberArgument(0)
        }
    },
    {
        opcode: 'pointLight',
        blockType: BlockType.COMMAND,
        text: translate(
            'point light position x: [PX] y: [PY] z: [PZ] radius: [RADIUS] ' +
                    'color: [COLOR] intensity: [INTENSITY] % shadow: [SHADOW] %',
            '点光源 position x: [PX] y: [PY] z: [PZ] radius: [RADIUS] ' +
                    'color: [COLOR] intensity: [INTENSITY] % shadow: [SHADOW] %'
        ),
        arguments: {
            PX: numberArgument(150),
            PY: numberArgument(150),
            PZ: numberArgument(300),
            RADIUS: numberArgument(0),
            ...lightArguments(100),
            SHADOW: numberArgument(0)
        }
    },
    {
        opcode: 'spotLight',
        blockType: BlockType.COMMAND,
        text: translate(
            'spot light position x: [PX] y: [PY] z: [PZ] target x: [TX] y: [TY] z: [TZ] ' +
                    'angle: [ANGLE] softness: [SOFTNESS] % radius: [RADIUS] ' +
                    'color: [COLOR] intensity: [INTENSITY] % shadow: [SHADOW] %',
            'スポットライト position x: [PX] y: [PY] z: [PZ] target x: [TX] y: [TY] z: [TZ] ' +
                    'angle: [ANGLE] softness: [SOFTNESS] % radius: [RADIUS] ' +
                    'color: [COLOR] intensity: [INTENSITY] % shadow: [SHADOW] %'
        ),
        arguments: {
            PX: numberArgument(0),
            PY: numberArgument(250),
            PZ: numberArgument(200),
            ...LIGHT_TARGET_ARGUMENTS,
            ANGLE: numberArgument(40),
            SOFTNESS: numberArgument(50),
            RADIUS: numberArgument(0),
            ...lightArguments(100),
            SHADOW: numberArgument(0)
        }
    },
    {
        opcode: 'clearLights',
        blockType: BlockType.COMMAND,
        text: translate('clear lights', 'ライトを消す')
    },
    {
        opcode: 'grouping',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: translate('grouping', 'グループ化')
    },
    {
        opcode: 'scene',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: translate('scene', 'シーン')
    },
    {
        opcode: 'bake',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: translate('bake', 'ベイク')
    },
    {
        opcode: 'transform',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: translate(
            `transform position x: [PX] y: [PY] z: [PZ] anchor x: [AX] y: [AY] z: [AZ] ` +
                    'rotation x: [RX] y: [RY] z: [RZ] scale x: [SX] y: [SY] z: [SZ]',
            `移動 position x: [PX] y: [PY] z: [PZ] anchor x: [AX] y: [AY] z: [AZ] ` +
                    'rotation x: [RX] y: [RY] z: [RZ] scale x: [SX] y: [SY] z: [SZ]'
        ),
        arguments: {
            PX: numberArgument(0),
            PY: numberArgument(0),
            PZ: numberArgument(0),
            AX: numberArgument(0),
            AY: numberArgument(0),
            AZ: numberArgument(0),
            ...ROTATION_ARGUMENTS,
            ...SCALE_ARGUMENTS
        }
    },
    {
        opcode: 'localTime',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: translate('time [MODE] [A] [B]', '時間 [MODE] [A] [B] で'),
        arguments: {
            MODE: {type: ArgumentType.STRING, menu: 'localTimeMode', defaultValue: 'posterize'},
            A: {type: ArgumentType.STRING, defaultValue: '12'},
            B: numberArgument(0)
        }
    },
    {
        opcode: 'motionBlur',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: translate(
            'motion blur shutter angle [ANGLE] phase [PHASE] samples [SAMPLES]',
            'モーションブラー シャッター角 [ANGLE] 位相 [PHASE] サンプル [SAMPLES]'
        ),
        arguments: {ANGLE: numberArgument(180), PHASE: numberArgument(-90), SAMPLES: numberArgument(8)}
    },
    {
        opcode: 'echo',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: translate(
            'echo count [COUNT] interval [INTERVAL] sec decay [DECAY] [MODE]',
            'エコー 回数 [COUNT] 間隔 [INTERVAL] 秒 減衰 [DECAY] 合成 [MODE]'
        ),
        arguments: {
            COUNT: numberArgument(4),
            INTERVAL: numberArgument(-0.05),
            DECAY: numberArgument(0.5),
            MODE: {type: ArgumentType.STRING, menu: 'echoMode', defaultValue: ECHO_MODES[0]}
        }
    },
    {
        opcode: 'composite',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: translate(
            'composite opacity: [OPACITY] % blend mode: [BLEND]',
            '合成 不透明度: [OPACITY] % ブレンド: [BLEND]'
        ),
        arguments: {
            OPACITY: numberArgument(100),
            BLEND: {type: ArgumentType.STRING, menu: 'blendMode', defaultValue: 'normal'}
        }
    },
    {
        opcode: 'keyframeTime',
        blockType: BlockType.REPORTER,
        text: translate('keyframe [ID] time', 'キーフレームの [ID] 番目'),
        arguments: {
            ID: numberArgument(1)
        }
    },
    {
        opcode: 'timeWithin',
        blockType: BlockType.BOOLEAN,
        text: translate('time within [T1] to [T2] sec', '[T1] から [T2] まで'),
        arguments: {
            T1: numberArgument(0),
            T2: numberArgument(1)
        }
    },
    {
        opcode: 'pass',
        blockType: BlockType.REPORTER,
        text: 'pass [POINTS] [COMPONENT] [TIME]',
        arguments: {
            POINTS: {
                type: ArgumentType.STRING,
                defaultValue: ''
            },
            COMPONENT: {type: ArgumentType.STRING, menu: 'pathComponent', defaultValue: 'x'},
            TIME: numberArgument(0)
        }
    }
];

const getObjectBlockMenus = () => ({
    blendMode: {
        acceptReporters: true,
        items: BLEND_MODES
    },
    shapeType: {
        acceptReporters: true,
        items: SHAPE_TYPES
    },
    localTimeMode: {
        acceptReporters: true,
        items: LOCAL_TIME_MODES
    },
    echoMode: {
        acceptReporters: true,
        items: ECHO_MODES
    },
    pathComponent: {
        acceptReporters: true,
        items: ['x', 'y']
    }
});

export {
    BLEND_MODES,
    ECHO_MODES,
    SHAPE_TYPES,
    getObjectBlockDefinitions,
    getObjectBlockMenus
};
