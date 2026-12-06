import { describe, expect, it } from 'vitest';
import { jsonLdString, seoDescription, seoTitle } from './site';

describe('seoTitle', () => {
  it('deja intacto un titulo corto y le pone la marca', () => {
    expect(seoTitle('Calendario')).toBe('Calendario — Innvita');
  });

  it('quita la coma colgante y recorta en palabra entera', () => {
    const titulo = seoTitle('AULA IMPACTO | Premio al Docente que Impulsa el Emprendimiento en la Comunidad Universitaria,');
    expect(titulo.length).toBeLessThanOrEqual(62);
    expect(titulo).toMatch(/…\s— Innvita$/);
    expect(titulo).not.toMatch(/[,|]\s*…/);
  });
});

describe('seoDescription', () => {
  it('colapsa espacios y quita markdown', () => {
    expect(seoDescription('**Hola**\n\n  mundo')).toBe('Hola mundo');
  });

  it('no pasa de 160 caracteres', () => {
    const texto = 'palabra '.repeat(60);
    const resultado = seoDescription(texto);
    expect(resultado.length).toBeLessThanOrEqual(160);
    expect(resultado.endsWith('…')).toBe(true);
  });
});

describe('jsonLdString', () => {
  it('escapa < para que un </script> no cierre el bloque', () => {
    expect(jsonLdString({ name: '</script><b>' })).not.toContain('<');
  });
});
