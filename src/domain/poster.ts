// The river as 1 SVG, sharp at any size. Everything in it is a path or live
// text, so a printer draws it at its own resolution.

import { config } from '~/config';
import { crossingsOf, linkShapes, regionKeys, shapeOf } from './draw';
import type { Index } from './family';
import { yOf, type River } from './layout';

const escape = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const n = (value: number) => Math.round(value * 10) / 10;

export type Poster = { svg: string; width: number; height: number; body: string; x: number; y: number };

export type PosterOptions = {
  title: string;
  /** Printed under the title, such as "74 people, 1868 to 2026". */
  subtitle?: string;
  /** Font rules to carry inside a file that travels on its own. */
  fontCss?: string;
};

export function posterSvg(index: Index, river: River, options: PosterOptions): Poster {
  const { colors, fonts } = config;
  const keys = regionKeys(river);
  const fillOf = (region: string) => {
    const key = keys.find((item) => item.region === region);
    return key ? colors.regions[key.fill]! : region ? 'url(#hatch)' : colors.paper;
  };
  const margin = 70;
  const axis = 54;
  const header = 118;
  const footer = 40;
  const x = Math.floor(river.left - margin - axis);
  const width = Math.max(720, Math.ceil(river.right - river.left + margin * 2 + axis));
  const bottom = yOf(river, river.maxYear);
  const y = -header;
  const height = Math.ceil(header + bottom + footer);
  const out: string[] = [];

  // Neatline and the years, like the grid on a survey sheet.
  out.push(`<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${colors.paper}"/>`);
  out.push(`<rect x="${x + 14}" y="${y + 14}" width="${width - 28}" height="${height - 28}" fill="none" stroke="${colors.ink}" stroke-width="1.2"/>`);
  out.push(`<rect x="${x + 19}" y="${y + 19}" width="${width - 38}" height="${height - 38}" fill="none" stroke="${colors.ink}" stroke-width=".5"/>`);
  for (let year = Math.ceil(river.minYear / 10) * 10; year <= river.maxYear; year += 10) {
    const at = n(yOf(river, year));
    out.push(`<path d="M${x + 19} ${at}H${x + width - 19}" stroke="${colors.ink}" stroke-width=".35" stroke-opacity=".45"/>`);
    out.push(`<text x="${x + 28}" y="${at - 4}" font-family="${escape(fonts.map)}" font-size="13">${year}</text>`);
  }

  const links = linkShapes(river);
  const crossings = crossingsOf(river, links);
  const shapes = river.bands.map((band) => shapeOf(river, band, index, crossings.get(band.id)));
  let id = 0;
  for (const shape of shapes) {
    if (shape.dry) {
      out.push(`<path d="${shape.outline}" fill="${colors.paper}" stroke="${colors.ink}" stroke-width=".9" stroke-dasharray="5 4"/>`);
      continue;
    }
    for (const part of shape.parts) out.push(`<path d="${part.d}" fill="${fillOf(part.region)}"/>`);
    if (shape.flow) out.push(`<path d="${shape.flow}" fill="none" stroke="${colors.ink}" stroke-width=".35"/>`);
    out.push(`<path d="${shape.banks}${shape.changes}${shape.end}" fill="none" stroke="${colors.ink}" stroke-width=".9"/>`);
    out.push(`<path d="${shape.cap}${shape.lock}" fill="none" stroke="${colors.ink}" stroke-width=".9"${shape.capUnsure ? ' stroke-dasharray="3 2.5"' : ''}/>`);
  }
  for (const link of links) {
    const stream = link.reason === 'far-parents';
    out.push(`<path d="${link.d}" fill="none" stroke="${colors.paper}" stroke-width="8"/>`);
    out.push(
      stream
        ? `<path d="${link.d}" fill="none" stroke="${colors.ink}" stroke-width="6"/><path d="${link.d}" fill="none" stroke="${fillOf(link.region)}" stroke-width="4.4"/>`
        : `<path d="${link.d}" fill="none" stroke="${colors.ink}" stroke-width="1.2" stroke-dasharray="${link.kind === 'partner' ? '7 3' : '2 3'}"/>`
    );
  }
  for (const shape of shapes) {
    if (!shape.label) continue;
    id += 1;
    const { label } = shape;
    out.push(`<path id="n${id}" d="${label.d}" fill="none"/>`);
    out.push(
      `<text font-family="${escape(fonts.map)}" font-size="${n(label.size)}" fill="${colors.ink}" dy="${n(label.size * 0.32)}"><textPath href="#n${id}" startOffset="8"><tspan font-style="italic">${escape(label.text)}</tspan>${label.dates ? `<tspan font-size="${n(label.size * 0.8)}" dx="${n(label.size * 0.6)}">${escape(label.dates)}</tspan>` : ''}</textPath></text>`
    );
  }

  // Title block and key.
  const top = y + 58;
  out.push(`<text x="${x + 36}" y="${top}" font-family="${escape(fonts.map)}" font-size="34">${escape(options.title)}</text>`);
  if (options.subtitle) out.push(`<text x="${x + 37}" y="${top + 22}" font-family="${escape(fonts.interface)}" font-size="11.5">${escape(options.subtitle)}</text>`);
  let keyX = x + 37;
  for (const key of keys) {
    out.push(`<rect x="${keyX}" y="${top + 36}" width="22" height="11" fill="${colors.regions[key.fill]}" stroke="${colors.ink}" stroke-width=".8"/>`);
    out.push(`<text x="${keyX + 28}" y="${top + 45.5}" font-family="${escape(fonts.interface)}" font-size="11">${escape(key.region)}</text>`);
    keyX += 48 + key.region.length * 6.1;
  }
  const body = out.join('');
  const defs = `<defs>${options.fontCss ? `<style>${options.fontCss}</style>` : ''}<pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="${colors.paper}"/><path d="M0 0V6" stroke="${colors.ink}" stroke-width=".7" stroke-opacity=".42"/></pattern></defs>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escape(options.title)}">${defs}${body}</svg>`;
  return { svg, width, height, body: defs + body, x, y };
}
