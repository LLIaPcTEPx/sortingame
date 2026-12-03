/**
 * Interface texts in Russian and English.
 *
 * @module i18n
 */

export const LANGS = ['ru', 'en'];

/** The language of the interface until the visitor picks another one. */
export const DEFAULT_LANG = 'en';

export const STRINGS = {
  ru: {
    title: 'sortingame — визуализатор сортировок со звуком',
    tagline: 'Сортировки, которые можно услышать. Всё бесплатно и без подписки.',
    soundOn: 'Звук включён',
    soundOff: 'Включить звук',
    soundUnsupported: 'Браузер не поддерживает Web Audio',
    share: 'Поделиться',
    shareCopied: 'Ссылка скопирована',
    shareFailed: 'Не удалось скопировать — ссылка уже в адресной строке',
    langButton: 'EN',
    langTitle: 'Switch to English',

    algos: 'Алгоритмы',
    cat_fast: 'Быстрые',
    cat_gap: 'С шагом и сети',
    cat_simple: 'Простые',
    cat_nocompare: 'Без сравнений',
    cat_fun: 'Ради шутки',
    cat_own: 'Свои',
    ownBadge: 'авторский',
    complexity: 'Сложность',

    play: 'Пуск',
    pause: 'Пауза',
    restart: 'Заново',
    step: 'Один шаг',
    shuffle: 'Перемешать',
    speed: 'Скорость',
    opsPerSec: 'оп/с',
    maxSpeed: 'макс',
    comparisons: 'Сравнений',
    swaps: 'Обменов',
    writes: 'Записей',
    reads: 'Чтений',
    ops: 'Операций',
    rate: 'Оп/с',
    time: 'Время',
    winner: 'Победитель',
    capped: 'Для этого алгоритма максимум — {n} элементов',
    photoSquare: 'Фото-пазл: число элементов округлено до квадрата — {n}',

    modeLabel: 'Режим',
    modeSolo: 'Один алгоритм',
    modeBattle: 'Битва',

    tab_look: 'Вид',
    tab_data: 'Данные',
    tab_battle: 'Битва',
    tab_sound: 'Звук',
    tab_video: 'Видео',

    shape: 'Форма',
    glyph: 'Форма элементов',
    glyphHint: 'Круг, квадрат, треугольник и другие — форма самих элементов. Плитки, соты, солнце и роза всегда остаются своей формы.',
    gradient: 'Градиент',
    custom: 'Свой',
    customHint: 'Соберите градиент из своих цветов: добавляйте точки, двигайте их и удаляйте лишние.',
    addStop: 'Добавить цвет',
    reverse: 'Развернуть',
    random: 'Случайный',
    removeStop: 'Удалить цвет',
    stopColor: 'Цвет точки',
    stopPos: 'Позиция точки',
    background: 'Фон',
    glow: 'Свечение',
    size: 'Размер',
    spin: 'Вращение',
    labels: 'Подписи на холсте',
    spinHint: 'Вращение заметно на формах, собранных вокруг центра: колесо, спираль, кольцо, солнце, улитка, роза, сердце.',

    count: 'Элементов',
    order: 'Начальный порядок',
    battle: 'Битва алгоритмов',
    battleHint: 'Один и тот же массив сортируют сразу несколько алгоритмов — кто справится первым?',
    battlePick: 'Выберите двух участников — битва включится сама. Форма, градиент и фон у всех общие.',
    battleLookHint: 'Остальное — свечение, размер, вращение и свой градиент — во вкладке «Вид».',
    racer1: 'Участник 1',
    racer2: 'Участник 2',
    swap: 'Поменять местами',
    addRival: 'Добавить соперника',
    removeRival: 'Убрать участника',
    racerAlgorithm: 'Алгоритм участника',
    photo: 'Фото-пазл',
    photoHint: 'Загрузите картинку — сортировка соберёт её обратно. Лучше всего на форме «Плитки». Фото не покидает ваше устройство.',
    photoLoad: 'Загрузить фото',
    photoClear: 'Убрать фото',
    photoError: 'Не удалось прочитать изображение',

    soundToggle: 'Звук',
    voice: 'Голос',
    volume: 'Громкость',
    soundHint: 'Высота ноты зависит от значения элемента. Сравнения, обмены и записи звучат по-разному, а у маленьких массивов ноты ложатся на пентатонику.',

    videoTitle: 'Запись видео',
    videoHint: 'Вертикальное видео 1080×1920 со звуком, без водяного знака. Во время записи видно, что именно записывается.',
    duration: 'Длительность',
    videoSpeed: 'Скорость записи',
    paceAuto: 'Авто',
    videoSpeedHint: 'Скорость можно менять прямо во время записи — например, чтобы ускорить процесс. «Авто» подбирает её так, чтобы сортировка заняла всю длительность.',
    dur5: '5 с',
    dur10: '10 с',
    dur20: '20 с',
    durFull: 'До конца',
    record: 'Записать',
    recording: 'Идёт запись…',
    stop: 'Остановить',
    download: 'Скачать видео',
    videoReady: 'Видео готово',
    videoUnsupported: 'Этот браузер не умеет записывать видео с холста',
    videoEmpty: 'Браузер не выдал данные видео — попробуйте другой браузер',
    videoNoSound: 'Звук выключен — видео будет без звука',

    footer: 'sortingame — все алгоритмы, формы, звуки и градиенты открыты и бесплатны.',
    shortcuts: 'Пробел — пуск/пауза · R — заново · S — перемешать · → — шаг · M — звук',
    moduleHint: 'Сайт собран из модулей JavaScript, поэтому его нужно открывать через локальный сервер: выполните «npm start» и зайдите на http://localhost:8080',

    order_shuffle: 'Случайный',
    order_reversed: 'Обратный',
    order_nearly: 'Почти готов',
    order_sawtooth: 'Пила',
    order_sine: 'Синус',
    order_organ: 'Орган',
    order_mountain: 'Гора',
    order_valley: 'Долина',
    order_sorted: 'Готовый',
  },

  en: {
    title: 'sortingame — sorting algorithms you can hear',
    tagline: 'Sorting algorithms you can hear. Everything is free, no subscription.',
    soundOn: 'Sound on',
    soundOff: 'Tap for sound',
    soundUnsupported: 'This browser has no Web Audio support',
    share: 'Share link',
    shareCopied: 'Link copied',
    shareFailed: 'Could not copy — the link is already in the address bar',
    langButton: 'RU',
    langTitle: 'Переключить на русский',

    algos: 'Algorithms',
    cat_fast: 'Fast',
    cat_gap: 'Gap & networks',
    cat_simple: 'Slow and simple',
    cat_nocompare: 'No comparing',
    cat_fun: 'Just for fun',
    cat_own: 'Original',
    ownBadge: 'original',
    complexity: 'Complexity',

    play: 'Play',
    pause: 'Pause',
    restart: 'Restart',
    step: 'Single step',
    shuffle: 'Shuffle',
    speed: 'Speed',
    opsPerSec: 'ops/s',
    maxSpeed: 'max',
    comparisons: 'Comparisons',
    swaps: 'Swaps',
    writes: 'Writes',
    reads: 'Reads',
    ops: 'Operations',
    rate: 'Ops/s',
    time: 'Time',
    winner: 'Winner',
    capped: 'This algorithm is capped at {n} elements',
    photoSquare: 'Photo puzzle: the number of elements is rounded down to a square — {n}',

    modeLabel: 'Mode',
    modeSolo: 'One algorithm',
    modeBattle: 'Battle',

    tab_look: 'Look',
    tab_data: 'Data',
    tab_battle: 'Battle',
    tab_sound: 'Sound',
    tab_video: 'Video',

    shape: 'Shape',
    glyph: 'Element shape',
    glyphHint: 'Circle, square, triangle and more — the shape of the elements themselves. Tiles, honeycomb, sunburst and rose always keep their own shape.',
    gradient: 'Gradient',
    custom: 'Custom',
    customHint: 'Build a gradient from your own colours: add stops, move them and remove the ones you do not need.',
    addStop: 'Add colour',
    reverse: 'Reverse',
    random: 'Random',
    removeStop: 'Remove colour',
    stopColor: 'Stop colour',
    stopPos: 'Stop position',
    background: 'Background',
    glow: 'Glow',
    size: 'Size',
    spin: 'Spin',
    labels: 'Labels on canvas',
    spinHint: 'Spin is visible on the shapes built around the centre: wheel, spiral, ring, sunburst, snail, rose, heart.',

    count: 'Elements',
    order: 'Start order',
    battle: 'Algorithm battle',
    battleHint: 'Several algorithms sort the very same array — who finishes first?',
    battlePick: 'Pick two racers — the battle starts by itself. Shape, gradient and background are shared by everyone.',
    battleLookHint: 'The rest — glow, size, spin and the custom gradient — is in the Look tab.',
    racer1: 'Racer 1',
    racer2: 'Racer 2',
    swap: 'Swap',
    addRival: 'Add rival',
    removeRival: 'Remove racer',
    racerAlgorithm: 'Racer algorithm',
    photo: 'Photo puzzle',
    photoHint: 'Upload a picture and the sort puts it back together. Best on the Tiles shape. The photo never leaves your device.',
    photoLoad: 'Upload photo',
    photoClear: 'Remove photo',
    photoError: 'Could not read the image',

    soundToggle: 'Sound',
    voice: 'Voice',
    volume: 'Volume',
    soundHint: 'The pitch of a note depends on the value of the element. Comparisons, swaps and writes sound different, and small arrays are snapped to a pentatonic scale.',

    videoTitle: 'Record video',
    videoHint: 'Vertical 1080×1920 video with sound and no watermark. While recording you see exactly what is being recorded.',
    duration: 'Duration',
    videoSpeed: 'Recording speed',
    paceAuto: 'Auto',
    videoSpeedHint: 'The speed can be changed while recording — to speed things up, for example. “Auto” picks a pace that makes the sort fill the chosen duration.',
    dur5: '5 s',
    dur10: '10 s',
    dur20: '20 s',
    durFull: 'Until sorted',
    record: 'Record',
    recording: 'Recording…',
    stop: 'Stop',
    download: 'Download video',
    videoReady: 'Video ready',
    videoUnsupported: 'This browser cannot record video from a canvas',
    videoEmpty: 'The browser produced no video data — try another browser',
    videoNoSound: 'Sound is off — the video will be silent',

    footer: 'sortingame — every algorithm, shape, sound and gradient is unlocked and free.',
    shortcuts: 'Space — play/pause · R — restart · S — shuffle · → — step · M — sound',
    moduleHint: 'The site is built from JavaScript modules, so it has to be opened through a local server: run “npm start” and go to http://localhost:8080',

    order_shuffle: 'Shuffle',
    order_reversed: 'Reversed',
    order_nearly: 'Nearly sorted',
    order_sawtooth: 'Sawtooth',
    order_sine: 'Sine',
    order_organ: 'Organ pipes',
    order_mountain: 'Mountain',
    order_valley: 'Valley',
    order_sorted: 'Sorted',
  },
};

/**
 * The language to start with: the stored choice when it is one we have,
 * English otherwise (whatever the browser says).
 *
 * @param {string | null | undefined} stored
 * @returns {'ru'|'en'}
 */
export function initialLang(stored) {
  return LANGS.includes(stored) ? stored : DEFAULT_LANG;
}

/**
 * Translator for one language.
 * @param {'ru'|'en'} lang
 * @returns {(key: string, vars?: Record<string, string | number>) => string}
 */
export function makeT(lang) {
  const dict = STRINGS[lang] || STRINGS.en;
  return (key, vars) => {
    let s = dict[key];
    if (s === undefined) s = STRINGS.en[key];
    if (s === undefined) return key;
    if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
    return s;
  };
}

/** Name of a starting order in `lang`. */
export function orderName(order, lang) {
  const dict = STRINGS[lang] || STRINGS.en;
  return dict[`order_${order}`] || order;
}

/** Localised field of an object with `{ ru, en }` names. */
export function localName(item, lang) {
  if (!item || !item.name) return '';
  return item.name[lang] || item.name.en || '';
}
