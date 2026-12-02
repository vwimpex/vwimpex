// Bearing illustration for cards without a photo: same symbols (#bs-<kind>) and the same shape rules as layouts/_partials/bearing-svg.html.
// The symbols come from layouts/_partials/pd-symbols.html, which the listing templates include once per page.
export function bearingSvg(type, part, size = 120) {
  const t = String(type || '').toLowerCase(), pre = ((String(part || '').match(/^[A-Za-z]+/) || [''])[0]).toUpperCase();
  let kind = 'ring';
  const housing = /pillow|plummer|flange|take.?up|insert bearing|mounted|mounting unit|housing unit|carriage bearing housing|housings?$/.test(t) && !/accessor|nut|washer|sleeve|bushing|adapter/.test(t);
  if (housing || /insert bearing|mounted .*unit/.test(t)) {
    kind = 'pillow';
    if (/^(F?SNL?N?|SD[A-Z]?|SE|SAF|SOFN|SNH|SNG)$/.test(pre)) kind = 'plummer';
    else if (/FL[A-Z]?$/.test(pre)) kind = 'oval';
    else if (/F[A-Z]{0,2}$/.test(pre)) kind = 'flange';
    else if (/P[A-Z]{0,3}$/.test(pre)) kind = 'pillow';
    else if (/T(BL)?$/.test(pre)) kind = 'takeup';
    else if (/plummer/.test(t)) kind = 'plummer';
    else if (/flange/.test(t)) kind = 'flange';
    else if (/take.?up/.test(t)) kind = 'takeup';
  } else if (/self.?align/.test(t)) kind = 'self';
  else if (/angular/.test(t)) kind = 'angular';
  else if (/ball/.test(t) && !/transfer|housing|seal|screw|spline|thrust/.test(t)) kind = 'deep';
  else if (/thrust.*ball|ball.*thrust/.test(t)) kind = 'deep';
  return `<svg class="bs m-steel" width="${size}" height="${Math.floor(size * 208 / 200)}" viewBox="0 0 200 208" aria-hidden="true" focusable="false"><use href="#bs-${kind}"/></svg>`;
}
