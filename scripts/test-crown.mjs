import assert from 'node:assert/strict';
import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { buildGirlGeometry, OPTIONS, defaultChoices } from '../src/character/girl.js';

// A light skin and dark hair make exposed crown vertices easy to distinguish.
for (const hero of ['girl','boy']) {
  for (const {id:hairStyle} of OPTIONS.hairStyle.values) {
    const geometry = buildGirlGeometry({...defaultChoices(hero), hairStyle,
      skin:OPTIONS.skin.values[0].id, hairColor:OPTIONS.hairColor.values[0].id});
    const model = new Mesh(geometry, new MeshBasicMaterial());
    for (const x of [-0.015,0.003,0.015]) {
      const ray = new Raycaster(new Vector3(x,2,0.005), new Vector3(0,-1,0));
      const hit = ray.intersectObject(model)[0];
      assert.ok(hit && hit.point.y > 1.54, hero + ' ' + hairStyle + ' crown height');
      assert.ok(geometry.attributes.color.getX(hit.face.a) < 0.5, hero + ' ' + hairStyle + ' exposed skin');
    }
    geometry.dispose();
    model.material.dispose();
  }
}
console.log('All hairstyles covered at three crown positions for both heroes');
