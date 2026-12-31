import * as THREE from 'three';

import {convertModelToGLB, exportGLB, loadGLBObject} from 'scratch-render/src/model-runtime-models';

const encode = text => new TextEncoder().encode(text);

// Two triangles in one object, each in its own material: the first one at x 0 to 1, the second at x 2 to 3.
const OBJ = `
v 0 0 0
v 1 0 0
v 0 1 0
v 2 0 0
v 3 0 0
v 2 1 0
vn 0 0 1
usemtl red
f 1//1 2//1 3//1
usemtl blue
f 4//1 5//1 6//1
`;
const MTL = `
newmtl red
Kd 1 0 0
newmtl blue
Kd 0 0 1
`;
// The same triangles. The FBX parser finds the levels of the file by its tabs.
const FBX = `; FBX 7.4.0 project file
FBXHeaderExtension:  {
    FBXVersion: 7400
}
Objects:  {
    Geometry: 1, "Geometry::shape", "Mesh" {
        Vertices: *18 {
            a: 0,0,0,1,0,0,0,1,0,2,0,0,3,0,0,2,1,0
        }
        PolygonVertexIndex: *6 {
            a: 0,1,-3,3,4,-6
        }
        LayerElementMaterial: 0 {
            MappingInformationType: "ByPolygon"
            ReferenceInformationType: "IndexToDirect"
            Materials: *2 {
                a: 0,1
            }
        }
    }
    Model: 2, "Model::shape", "Mesh" {
        Version: 232
    }
    Material: 3, "Material::red", "" {
        ShadingModel: "lambert"
        Properties70:  {
            P: "DiffuseColor", "Color", "", "A",1,0,0
        }
    }
    Material: 4, "Material::blue", "" {
        ShadingModel: "lambert"
        Properties70:  {
            P: "DiffuseColor", "Color", "", "A",0,0,1
        }
    }
}
Connections:  {
    C: "OO",2,0
    C: "OO",1,2
    C: "OO",3,2
    C: "OO",4,2
}
`.replace(/ {4}/g, '\t');

/**
 * @param {THREE.Object3D} object A loaded model.
 * @returns {object} For every material its color and the x of the vertices drawn in it.
 */
const getMaterials = object => {
    const materials = {};
    object.traverse(child => {
        if (!child.isMesh) return;
        const {attributes: {position}, index} = child.geometry;
        const count = index ? index.count : position.count;
        materials[child.material.name] = {
            color: child.material.color.getHex(),
            x: Array.from({length: count}, (_, i) => position.getX(index ? index.getX(i) : i))
        };
    });
    return materials;
};

const expectTwoColors = ({blue, red}) => {
    expect(red.color).toBe(0xff0000);
    expect(blue.color).toBe(0x0000ff);
    expect(red.x).toHaveLength(3);
    expect(blue.x).toHaveLength(3);
    expect(Math.max(...red.x)).toBeLessThan(Math.min(...blue.x));
};

describe('Model conversion', () => {
    const {FileReader: originalFileReader} = global;

    beforeAll(() => {
        jest.spyOn(console, 'warn').mockImplementation(() => {});
        // GLTFExporter reads the file it made with a FileReader, which Node.js does not have.
        global.FileReader = class {
            readAsArrayBuffer (blob) {
                blob.arrayBuffer().then(result => {
                    this.result = result;
                    this.onloadend();
                });
            }
        };
    });

    afterAll(() => {
        global.FileReader = originalFileReader;
        jest.restoreAllMocks();
    });

    test('keeps the faces of an OBJ object in their own materials', async () => {
        const {glb, triangles} = await convertModelToGLB('obj', encode(OBJ), encode(MTL));
        expectTwoColors(getMaterials(await loadGLBObject(glb)));
        expect(triangles).toBe(2);
    });

    test('keeps the faces of an FBX mesh in their own materials', async () => {
        const {glb} = await convertModelToGLB('fbx', encode(FBX));
        expectTwoColors(getMaterials(await loadGLBObject(glb)));
    });

    test('leaves out a material without faces', async () => {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
        geometry.setIndex([0, 1, 2]);
        geometry.addGroup(0, 3, 0);
        geometry.addGroup(3, 0, 1);
        const mesh = new THREE.Mesh(geometry, ['used', 'unused'].map(name => (
            new THREE.MeshStandardMaterial({name})
        )));
        const object = await loadGLBObject(await exportGLB(mesh, []));
        expect(Object.keys(getMaterials(object))).toEqual(['used']);
    });
});
