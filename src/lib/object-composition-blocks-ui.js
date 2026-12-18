import {
    BLEND_MODES,
    ECHO_MODES,
    LOCAL_TIME_MODES,
    PRIMARY,
    SECONDARY,
    TERTIARY
} from '../../scratch-vm/src/lib/object-blocks';
import {localize} from '../../scratch-vm/src/lib/movie-block-l10n';

const numberInput = name => ({type: 'input_value', name});
const statementInput = {type: 'input_statement', name: 'SUBSTACK'};

const objectDefinition = (definition, locale) => Object.assign({
    category: localize(locale, 'Objects', 'レイヤー'),
    colour: PRIMARY,
    colourSecondary: SECONDARY,
    colourTertiary: TERTIARY
}, definition);

const installObjectCompositionBlockDefinitions = (ScratchBlocks, locale = 'en') => {
    const installObjectBlock = (opcode, definition) => {
        ScratchBlocks.Blocks[opcode] = {
            init: function () {
                this.jsonInit(objectDefinition(definition, locale));
                // Scratch's statement-shape extension forces inline inputs. Transform deliberately uses
                // one readable row per transform component, so reapply its explicit layout after extensions.
                if (definition.inputsInline === false) this.setInputsInline(false);
            }
        };
    };

    installObjectBlock('objects_transform', {
        message0: localize(locale, 'transform', '移動'),
        message1: 'position x: %1 y: %2 z: %3',
        args1: [numberInput('PX'), numberInput('PY'), numberInput('PZ')],
        message2: 'anchor x: %1 y: %2 z: %3',
        args2: [numberInput('AX'), numberInput('AY'), numberInput('AZ')],
        message3: 'rotation x: %1 y: %2 z: %3',
        args3: [numberInput('RX'), numberInput('RY'), numberInput('RZ')],
        message4: 'scale x: %1 y: %2 z: %3',
        args4: [numberInput('SX'), numberInput('SY'), numberInput('SZ')],
        message5: '%1',
        args5: [statementInput],
        inputsInline: false,
        extensions: ['shape_statement']
    });

    const localTimeLabels = {
        offset: ['offset', 'ずらす', 'ずらす'],
        speed: ['speed', '速度', 'そくど'],
        posterize: ['posterize', 'ポスタライズ', 'ぽすたらいず'],
        freeze: ['freeze', '止める', 'とめる'],
        loop: ['loop', 'ループ', 'るーぷ'],
        reverse: ['reverse', '逆再生', 'ぎゃくさいせい'],
        remap: ['remap', 'リマップ', 'りまっぷ']
    };
    installObjectBlock('objects_localTime', {
        message0: localize(locale, 'time %1 %2 %3', '時間 %1 %2 %3 で', 'じかん %1 %2 %3 で'),
        args0: [
            {
                type: 'field_dropdown',
                name: 'MODE',
                options: LOCAL_TIME_MODES.map(mode => [localize(locale, ...localTimeLabels[mode]), mode])
            },
            numberInput('A'),
            numberInput('B')
        ],
        message1: '%1',
        args1: [statementInput],
        extensions: ['shape_statement']
    });

    installObjectBlock('objects_motionBlur', {
        message0: localize(locale, 'motion blur shutter angle %1 phase %2 samples %3',
            'モーションブラー シャッター角 %1 位相 %2 サンプル %3',
            'もーしょんぶらー しゃったーかく %1 いそう %2 さんぷる %3'),
        args0: [numberInput('ANGLE'), numberInput('PHASE'), numberInput('SAMPLES')],
        message1: '%1',
        args1: [statementInput],
        extensions: ['shape_statement']
    });

    const echoLabels = {
        'composite in back': ['composite in back', '後ろに合成', 'うしろにごうせい'],
        'composite in front': ['composite in front', '前に合成', 'まえにごうせい'],
        'add': ['add', '加算', 'かさん'],
        'max': ['max', '最大', 'さいだい']
    };
    installObjectBlock('objects_echo', {
        message0: localize(locale, 'echo count %1 interval %2 sec decay %3 %4',
            'エコー 回数 %1 間隔 %2 秒 減衰 %3 合成 %4',
            'えこー かいすう %1 かんかく %2 びょう げんすい %3 ごうせい %4'),
        args0: [
            numberInput('COUNT'),
            numberInput('INTERVAL'),
            numberInput('DECAY'),
            {
                type: 'field_dropdown',
                name: 'MODE',
                options: ECHO_MODES.map(mode => [localize(locale, ...echoLabels[mode]), mode])
            }
        ],
        message1: '%1',
        args1: [statementInput],
        extensions: ['shape_statement']
    });

    installObjectBlock('objects_bake', {
        message0: localize(locale, 'bake', 'ベイク'),
        message1: '%1',
        args1: [statementInput],
        extensions: ['shape_statement']
    });

    installObjectBlock('objects_composite', {
        message0: localize(locale, 'composite opacity: %1 %% blend mode: %2', '合成 不透明度: %1 %% ブレンド: %2'),
        args0: [
            numberInput('OPACITY'),
            {
                type: 'field_dropdown',
                name: 'BLEND',
                options: BLEND_MODES.map(mode => [mode, mode])
            }
        ],
        message1: '%1',
        args1: [statementInput],
        extensions: ['shape_statement']
    });

    installObjectBlock('objects_keyframeTime', {
        message0: localize(locale, 'keyframe %1 time', 'キーフレームの %1 番目'),
        args0: [numberInput('ID')],
        inputsInline: true,
        extensions: ['output_number']
    });

    installObjectBlock('objects_timeWithin', {
        message0: localize(locale, 'time within %1 to %2 sec', '%1 から %2 まで'),
        args0: [numberInput('T1'), numberInput('T2')],
        inputsInline: true,
        extensions: ['output_boolean']
    });

    installObjectBlock('objects_pass', {
        message0: 'pass %1 %2 %3',
        args0: [
            numberInput('POINTS'),
            {
                type: 'field_dropdown',
                name: 'COMPONENT',
                options: [['x', 'x'], ['y', 'y']]
            },
            numberInput('TIME')
        ],
        inputsInline: true,
        extensions: ['output_number']
    });

};

export default installObjectCompositionBlockDefinitions;
