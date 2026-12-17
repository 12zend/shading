import BlockType from '../extension-support/block-type';

/**
 * Blocks that plugins add to one of the core categories (Objects, Simulation). Each contribution is
 * {id, blocks, menus, methods}: blocks and menus use the getInfo() format, and methods[opcode](args, util) runs a
 * block.
 */
class BlockContributions {
    /**
     * @param {string} extensionId The category's extension id, and the prefix of its opcodes.
     * @param {string} categoryName The category's name in error messages.
     */
    constructor (extensionId, categoryName) {
        this.extensionId = extensionId;
        this.categoryName = categoryName;
        // Contributions by runtime, then by id.
        this.byRuntime = new WeakMap();
    }

    _get (runtime) {
        if (!this.byRuntime.has(runtime)) this.byRuntime.set(runtime, new Map());
        return this.byRuntime.get(runtime);
    }

    _find (runtime, opcode) {
        for (const contribution of this._get(runtime).values()) {
            const block = contribution.blocks.find(candidate => candidate.opcode === opcode);
            if (block) return {block, method: contribution.methods[opcode]};
        }
        return null;
    }

    _refresh (vm) {
        const extensionManager = vm.extensionManager;
        if (!extensionManager || !extensionManager.isExtensionLoaded(this.extensionId)) return;
        Promise.resolve(extensionManager.refreshBlocks(this.extensionId)).catch(() => {});
    }

    /**
     * Add blocks to the category.
     * @param {VirtualMachine} vm The VM.
     * @param {object} contribution {id, blocks, menus, methods}.
     * @returns {Function} Removes the blocks again.
     */
    register (vm, contribution) {
        if (!contribution || !Array.isArray(contribution.blocks)) {
            throw new TypeError(`${this.categoryName} blocks need a blocks list.`);
        }
        const id = String(contribution.id || '');
        if (!id) throw new TypeError(`${this.categoryName} blocks need an id.`);
        const contributions = this._get(vm.runtime);
        if (contributions.has(id)) throw new Error(`${this.categoryName} blocks ${id} are already registered.`);
        const blocks = contribution.blocks.filter(block => block && typeof block === 'object');
        const methods = Object.assign({}, contribution.methods);
        for (const block of blocks) {
            if (!/^[a-z0-9_]+$/i.test(String(block.opcode || ''))) {
                throw new Error(`Invalid ${this.categoryName} block opcode: ${block.opcode}`);
            }
            if (this._find(vm.runtime, block.opcode)) {
                throw new Error(`The ${this.categoryName} block ${block.opcode} is already registered.`);
            }
            if (typeof methods[block.opcode] !== 'function') {
                throw new TypeError(`${this.categoryName} block ${block.opcode} needs a method.`);
            }
        }
        const entry = {id, blocks, menus: Object.assign({}, contribution.menus), methods};
        contributions.set(id, entry);
        this._refresh(vm);
        return () => {
            if (contributions.get(id) !== entry) return;
            contributions.delete(id);
            this._refresh(vm);
        };
    }

    /**
     * Append the contributed blocks and menus to the category's own.
     * @param {object} extension The category's extension object; it gets a method for every block and menu. The
     * methods stay when a contribution is removed, and then do nothing.
     * @param {Runtime} runtime The runtime.
     * @param {object} info The category's getInfo() result, changed in place.
     * @returns {object} info.
     */
    addToInfo (extension, runtime, info) {
        const coreOpcodes = new Set(info.blocks.map(block => block.opcode));
        for (const contribution of this._get(runtime).values()) {
            for (const block of contribution.blocks) {
                if (coreOpcodes.has(block.opcode)) continue;
                const func = `contributed_${block.opcode}`;
                extension[func] = (args, util) => {
                    const owner = this._find(runtime, block.opcode);
                    if (!owner) return;
                    const result = owner.method(args, util);
                    // Commands must not hand a value (or Promise) back to the VM.
                    if (owner.block.blockType && owner.block.blockType !== BlockType.COMMAND) return result;
                };
                info.blocks.push(Object.assign({}, block, {func}));
            }
            for (const name of Object.keys(contribution.menus)) {
                if (Object.prototype.hasOwnProperty.call(info.menus, name)) continue;
                const menu = contribution.menus[name];
                if (menu && typeof menu.items === 'function') {
                    const func = `contributedMenu_${name}`;
                    extension[func] = (...menuArgs) => menu.items(...menuArgs);
                    info.menus[name] = Object.assign({}, menu, {items: func});
                } else {
                    info.menus[name] = menu;
                }
            }
        }
        return info;
    }
}

export default BlockContributions;
