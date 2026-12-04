// Название товара из адреса ссылки — запасной путь, когда магазин не отдаёт карточку (Kaspi вне Казахстана, Ozon).
// Kaspi, Ozon и другие пишут адрес транслитом: «naushniki-apple-airpods-pro-2» → «Наушники Apple AirPods Pro 2».
// Русские слова узнаём по словарю частых слов и по явным признакам транслита; бренды и модели оставляем латиницей.

const RU_WORDS = new Set(
  `smartfon smartfony noutbuk noutbuki naushniki besprovodnye besprovodnaya besprovodnoi nabor nabory kniga knigi igra igry nastolnaya nastolnye
  kolonka portativnaya chasy umnye umnaya umnyi kofe chai pled kruzhka kruzhki sumka ryukzak termos termokruzhka lampa igrushka igrushki konstruktor
  parfyum parfyumernaya voda krem podarochnyi podarochnye podarochnyi sertifikat televizor planshet fen utyug pylesos chainik mikser blender kreslo
  kurtka krossovki botinki shapka sharf perchatki noski plate futbolka khudi svitshot dlya i s v na iz bez po ot chekhol steklo zaryadnoe ustroistvo
  kabel mysh klaviatura monitor kamera fotoapparat robot ochki elektricheskaya elektricheskii zubnaya shchetka britva massazher svecha svechi aromat
  dukhi tualetnaya kosmetika ukhod uvlazhnyayushchii shampun gel krem-gel postelnoe bele podushka odeyalo polotentse posuda skovoroda kastryulya
  nozh nozhi tarelka bokal bokaly stakan sok shokolad konfety chernyi chernaya chernye belyi belaya belye seryi seraya serye sinii sinyaya krasnyi
  krasnaya zelenyi zelenaya rozovyi rozovaya goluboi zheltyi zolotoi serebristyi bezhevyi korichnevyi fioletovyi muzhskoi muzhskaya zhenskii zhenskaya
  detskii detskaya detskie sportivnyi sportivnaya podarok podarki kalendar ezhednevnik bloknot ruchka ruchki risovaniya kraski kisti albom
  pazl pazly myagkaya figurka sbornaya avtomobil vertolet kvadrokopter samokat velosiped gantel kovrik iogi butylka
  kofemashina mashina dlja risovanija risovaniya predmetov monopoliya`.split(/\s+/),
);

// явные признаки русского транслита, которых почти не бывает в английских словах
const MARKERS = /(zh|kh|shch|ts[aeiouy]|yu|ya|ija$|[^aeiou]yi$|ii$|yy$|iy$|aya$|oe$|ye$|ykh$|ikh$|ogo$|nyi$|tsiya$)/;
const LATIN_KEEP = new Set(['iphone', 'ipad', 'airpods', 'macbook', 'xiaomi', 'redmi', 'yandex', 'yamaha', 'toyota', 'hyundai', 'kenya', 'maya', 'zhiyun', 'lego', 'diego']);
// мягкий знак транслит теряет — для частых слов пишем как надо
const EXACT: Record<string, string> = {
  nastolnaya: 'настольная', nastolnye: 'настольные', nastolnyi: 'настольный', postelnoe: 'постельное', bele: 'бельё', shampun: 'шампунь',
  kalendar: 'календарь', kabel: 'кабель', mysh: 'мышь', parfyumernaya: 'парфюмерная', pazl: 'пазл', gantel: 'гантель', avtomobil: 'автомобиль',
  zaryadnoe: 'зарядное', ustroistvo: 'устройство', goluboi: 'голубой', zolotoi: 'золотой', muzhskoi: 'мужской', besprovodnoi: 'беспроводной',
};
const BRAND_CASE: Record<string, string> = {
  iphone: 'iPhone', ipad: 'iPad', airpods: 'AirPods', macbook: 'MacBook', playstation: 'PlayStation', lego: 'LEGO', mclaren: 'McLaren',
  delonghi: "De'Longhi", jbl: 'JBL', hp: 'HP', lg: 'LG', bmw: 'BMW', ps5: 'PS5', usb: 'USB', led: 'LED',
};

const MULTI: [string, string][] = [
  ['shch', 'щ'], ['sch', 'щ'], ['zh', 'ж'], ['kh', 'х'], ['ts', 'ц'], ['ch', 'ч'], ['sh', 'ш'], ['yu', 'ю'], ['ya', 'я'], ['yo', 'ё'],
  ['ja', 'я'], ['ju', 'ю'], ['jo', 'ё'],
];
const SINGLE: Record<string, string> = {
  a: 'а', b: 'б', v: 'в', g: 'г', d: 'д', e: 'е', z: 'з', i: 'и', k: 'к', l: 'л', m: 'м', n: 'н', o: 'о', p: 'п', r: 'р', s: 'с',
  t: 'т', u: 'у', f: 'ф', h: 'х', c: 'ц', w: 'в', x: 'кс', j: 'й', q: 'к',
};
const VOWELS = 'aeiouy';
const UNITS = new Set(['ml', 'mm', 'sm', 'kg', 'g', 'l', 'm', 'sm', 'x']);

export function toCyrillic(word: string): string {
  let out = '';
  for (let i = 0; i < word.length; ) {
    const rest = word.slice(i);
    if (/^yi$|^yy$/.test(rest)) { out += 'ый'; break; }
    if (/^ii$|^iy$/.test(rest)) { out += 'ий'; break; }
    const multi = MULTI.find(([lat]) => rest.startsWith(lat));
    if (multi) { out += multi[1]; i += multi[0].length; continue; }
    const ch = word[i];
    if (ch === 'y') {
      // после гласной — «й» (maika), иначе «ы» (umnye)
      out += i > 0 && VOWELS.includes(word[i - 1]) ? 'й' : 'ы';
    } else out += SINGLE[ch] ?? ch;
    i++;
  }
  return out;
}

const isRussian = (w: string) => !LATIN_KEEP.has(w) && (RU_WORDS.has(w) || (/^[a-z]+$/.test(w) && w.length > 3 && MARKERS.test(w)));

/** Слова из адреса → читаемое название; русские слова — кириллицей, если в названии они вообще есть. */
export function humanizeSlug(words: string[]): string {
  const lower = words.map((w) => w.toLowerCase());
  const ru = lower.map((w) => w.length > 2 && isRussian(w));
  const out = lower.map((w, i) => {
    if (BRAND_CASE[w]) return BRAND_CASE[w];
    // предлоги (для, с, в) — только между русскими словами, иначе это часть модели: «Magnifica S»
    const shortRu = w.length <= 2 && RU_WORDS.has(w) && (ru[i - 1] || ru[i + 1]);
    if (ru[i] || shortRu) return EXACT[w] ?? toCyrillic(w);
    if (/^\d+(gb|tb|mb)$/.test(w)) return w.toUpperCase(); // 128gb → 128GB
    if (/\d/.test(w) && /[a-z]/.test(w) && !/^\d+(mm|ml|sm|kg|g|l|m)$/.test(w)) return w.toUpperCase(); // 1000xm5 → 1000XM5
    if (w.length <= 2 && !UNITS.has(w)) return w.toUpperCase(); // модель «S», «WH»
    return w.length > 2 ? w[0].toUpperCase() + w.slice(1) : w;
  });
  const s = out.join(' ');
  return s[0].toUpperCase() + s.slice(1);
}
