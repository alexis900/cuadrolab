import { describe, expect, it } from 'vitest';
import { deflateSync, strToU8 } from 'fflate';
import { getMcbs, getRcds } from './calc';
import { analyzeProject } from './compliance';
import { encodeProjectLink, parseProjectLink } from './deepLink';
import { createProjectFromTemplate, TEMPLATES, type TemplateId } from './templates';
import type { Project } from './types';

const BASE_URL = 'https://alexis900.github.io/cuadrolab/';

function project(id: TemplateId = 'elevated'): Project {
  return createProjectFromTemplate(id, new Date('2026-04-01T09:00:00.000Z'));
}

function hashFrom(link: string): string {
  const index = link.indexOf('#');
  return index >= 0 ? link.slice(index) : '';
}

describe('QR deep links', () => {
  it.each(['elevated', 'elevated-solar', 'basic', 'commercial'] as const)(
    'round-trips the %s template with a compact link that stays REBT compliant',
    (templateId) => {
      const source = project(templateId);
      const link = encodeProjectLink(source, 'project', BASE_URL);
      expect(link.startsWith(`${BASE_URL}#project=`)).toBe(true);
      // Short enough for a comfortable, printable QR code.
      expect(link.length).toBeLessThan(700);

      const parsed = parseProjectLink(hashFrom(link));
      expect(parsed).not.toBeNull();
      if (!parsed) return;
      expect(parsed.target).toBe('project');
      expect(parsed.project.installation).toBe(source.installation);
      expect(parsed.project.grade).toBe(source.grade);
      expect(parsed.project.system).toBe(source.system);
      expect(parsed.project.supplyLine).toBe(source.supplyLine);
      expect(parsed.project.enclosureModules).toBe(source.enclosureModules);
      expect(parsed.project.ipRating).toBe(source.ipRating);
      expect(parsed.project.ikRating).toBe(source.ikRating);
      expect(parsed.project.height).toBe(source.height);
      expect(parsed.project.room).toBe(source.room);
      expect(parsed.project.nameKey).toBe(source.nameKey);
      expect(parsed.project.devices).toHaveLength(source.devices.length);
      expect(parsed.project.solar).toEqual(source.solar);
      expect(analyzeProject(parsed.project).status).toBe('pass');
    },
  );

  it('preserves custom names, circuit settings, layout and RCD assignments', () => {
    const source = project('elevated');
    source.name = 'Cuadro de taller';
    delete source.nameKey;
    const c1 = getMcbs(source).find((mcb) => mcb.code === 'C1')!;
    c1.name = 'Luz del salón';
    delete c1.nameKey;
    c1.power = 650;
    c1.length = 27;
    c1.section = 2.5;
    c1.rail = 2;
    c1.slot = 10;
    c1.rating = 16;

    const link = encodeProjectLink(source, 'report', 'http://127.0.0.1:4173/');
    expect(link.startsWith('http://127.0.0.1:4173/#report=')).toBe(true);

    const parsed = parseProjectLink(hashFrom(link));
    expect(parsed).not.toBeNull();
    if (!parsed) return;
    expect(parsed.target).toBe('report');
    expect(parsed.project.name).toBe('Cuadro de taller');
    expect(parsed.project.nameKey).toBeUndefined();

    const parsedC1 = getMcbs(parsed.project).find((mcb) => mcb.code === 'C1')!;
    expect(parsedC1).toMatchObject({
      name: 'Luz del salón',
      power: 650,
      length: 27,
      section: 2.5,
      rail: 2,
      slot: 10,
      rating: 16,
    });
    expect(parsedC1.nameKey).toBeUndefined();
    const rcds = getRcds(parsed.project);
    expect(rcds.map((rcd) => rcd.label)).toEqual(['ID 1', 'ID 2']);
    expect(parsedC1.rcdId).toBe(rcds[0]!.id);
    // Template circuits without custom name keep their translation key.
    expect(getMcbs(parsed.project).find((mcb) => mcb.code === 'C2')?.nameKey).toBe('circuits.c2');

    // Transient simulation state is not carried in the link.
    expect(parsed.project.simulation.loadFactor).toBe(1);
    expect(parsed.project.loadSimulation).toEqual({ powers: {}, connected: {} });
  });

  it('encodes and decodes a deep link with a report target', () => {
    const link = encodeProjectLink(project('basic'), 'report', BASE_URL);
    const parsed = parseProjectLink(hashFrom(link));
    expect(parsed?.target).toBe('report');
    expect(parsed?.project.nameKey).toBe('templates.basic.name');
  });

  it('still accepts legacy deflated JSON payloads', () => {
    const source = project('basic');
    const { simulation: _simulation, loadSimulation: _loadSimulation, ...legacy } = source;
    void _simulation;
    void _loadSimulation;
    const compressed = deflateSync(strToU8(JSON.stringify(legacy)), { level: 9 });
    let binary = '';
    for (const byte of compressed) binary += String.fromCharCode(byte);
    const encoded = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    const parsed = parseProjectLink(`#report=${encoded}`);
    expect(parsed).not.toBeNull();
    expect(parsed?.target).toBe('report');
    expect(parsed?.project.devices).toHaveLength(source.devices.length);
    expect(parsed?.project.nameKey).toBe('templates.basic.name');
  });

  it('rejects malformed, tampered or oversized deep links', () => {
    expect(parseProjectLink('')).toBeNull();
    expect(parseProjectLink('#project=')).toBeNull();
    expect(parseProjectLink('#project=***')).toBeNull();
    expect(parseProjectLink('#unknown=abcdef')).toBeNull();
    expect(parseProjectLink('#project=AAAA')).toBeNull();
    expect(parseProjectLink(`#project=${'A'.repeat(30_000)}`)).toBeNull();
    // Valid base64url/deflate but not a project: sanitizer rejects it.
    const compressed = deflateSync(strToU8(JSON.stringify([9, 9, 9])), { level: 9 });
    let binary = '';
    for (const byte of compressed) binary += String.fromCharCode(byte);
    const encoded = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    expect(parseProjectLink(`#project=${encoded}`)).toBeNull();
    expect(TEMPLATES.length).toBe(5);
  });
});
