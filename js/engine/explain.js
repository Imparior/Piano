// Explain layer (plan 2026-12-15 parts 9 and 13, thread W1-D). Pure data and rules, no DOM, no clock.
//   typeOf(task) / screenType(screen)  which kind of exercise this is (one entry each in ENTRIES)
//   ENTRIES  what to do, what for, how, which terms it uses; Russian text is the default, English is the switch
//   TERMS    the twelve terms every lesson may use, each with a short intro (the term gate)
//   lessonFor(...)   the sheet "? I don't understand": steps, lit keys, numbers, the turn at the end with five help levels
//   ivlRule(...)     the ONE English wording of an interval rule, used by Build a chord, the trainer and the staff course
//   causeOf(...)     why a wrong key was wrong (letters / sign / direction / black / other), stored on the attempt
// Notes are named by letters only (C, B♭), never solfège.
import { INTERVALS, LETTERS, isWhite, noteName } from './theory.js';

export const LANGS = ['ru', 'en'];
export const HELP_LEVELS = ['Full demo', 'Both keys lit', 'First key lit', 'Find the second', 'Check, no help'];
export const HELP_RU = ['Полный показ', 'Обе клавиши подсвечены', 'Подсвечена первая', 'Найди вторую', 'Проверка без помощи'];

/* ---------- one wording of the interval rule (English, used in hints and mistake lines) ---------- */
const ORD = { 2: '2nd', 3: '3rd', 4: '4th', 5: '5th', 6: '6th', 7: '7th', 8: 'octave' };
export const ordinal = (n) => ORD[n] || n + 'th';
const letterRun = (first, n, up) => {
  const li = Math.max(0, LETTERS.indexOf(String(first || 'C')[0].toUpperCase()));
  return Array.from({ length: n }, (_, i) => LETTERS[(((li + (up ? i : -i)) % 7) + 7) % 7]);
};
// "A 3rd is 3 letters: count the first note as 1, C 1 · D 2 · E 3. Press C and E; D is counted, not pressed."
// n = letters counted (2nd = 2 ... octave = 8); first = letter of the first note; up = false counts down; press 'second'
// is the staff course form where the first key is already lit and only the second one is played.
export function ivlRule(n, first = null, up = true, press = 'both') {
  const head = (n === 8 ? 'An octave is 8 letters' : 'A ' + ordinal(n) + ' is ' + n + ' letters') + (up ? '' : ' down');
  if (!first) { // no letters: the rule on a task screen must not give the answer away
    const cnt = n <= 4 ? Array.from({ length: n }, (_, i) => i + 1).join(', ') : '1, 2, 3 … ' + n;
    return head + ': count the first note as 1, then ' + cnt.replace(/^1, /, '') + '. ' + (press === 'second' ? 'Press only the last one' : 'Press the first and the last') + (n > 2 ? '; the ones between are counted, not pressed.' : '.');
  }
  const ls = letterRun(first, n, up);
  const shown = n <= 5 ? ls.map((l, i) => l + ' ' + (i + 1)).join(' · ') : ls.slice(0, 3).map((l, i) => l + ' ' + (i + 1)).join(' · ') + ' · … · ' + ls[n - 1] + ' ' + n;
  const mid = n === 2 ? ' (the very next letter).' : n === 3 ? '. ' + ls[1] + ' is counted, not pressed.' : '. The letters between are counted, not pressed.';
  const end = n === 8 ? 'the next ' + ls[7] + ' up' : ls[n - 1];
  const act = press === 'second' ? 'Press only ' + end : 'Press ' + ls[0] + ' and ' + end;
  return head + ': count the first note as 1, ' + shown + '. ' + act + mid;
}

/* ---------- why a wrong key was wrong ---------- */
// task: a Build a chord / interval task; wrong: the ids pressed instead (the last one counts). null = no reason known.
export function causeOf(task, wrong) {
  if (!task || !wrong || !wrong.length) return null;
  let r, t;
  if (task.kind === 'interval' && task.staff && task.staff.length === 2) { r = task.staff[0].m; t = task.staff[1].m; } else {
    const st = (task.steps || []).find((s) => s.ids && s.ids.length === 2 && task.kind === 'build');
    if (!st) return task.kind === 'chord' ? 'chord' : null;
    [r, t] = st.ids;
  }
  const o = wrong[wrong.length - 1], up = t > r;
  const delta = Math.abs(t - r);
  if (up ? o <= r : o >= r) return 'direction';
  const letters = (a, b) => { const lo = Math.min(a, b), hi = Math.max(a, b); let c = 0; for (let k = lo; k <= hi; k++) if (isWhite(k)) c++; return c; };
  const whiteOnly = task.kind === 'build' && ['third', 'fifth', 'octave'].includes(task.what); // these ask white keys only
  if (!isWhite(o) && whiteOnly) return 'black';
  const dd = Math.abs(o - r);
  if (dd === delta) return 'other';
  if (whiteOnly) return letters(r, o) !== letters(r, t) ? 'letters' : 'other';
  return Math.abs(dd - delta) === 1 ? 'sign' : 'letters'; // major / minor: one key off is the sign, more is the wrong number of letters
  return 'other';
}

/* ---------- terms ---------- */
export const TERMS = {
  interval: { ru: ['Интервал', 'Интервал — расстояние между двумя нотами. Его считают буквами: от C4 до E4 три буквы, это терция.'], en: ['Interval', 'An interval is the distance between two notes. You count it in letters: C4 to E4 is three letters, a third.'], keys: [60, 64], lab: { 60: 'C4', 64: 'E4' }, num: { 60: 1, 62: 2, 64: 3 } },
  third: { ru: ['Терция', 'Терция — три буквы: первая нота — 1, вторая — 2, третья — 3. Нажимаем первую и третью, средняя считается, но не нажимается.'], en: ['Third', 'A third is three letters: the first note is 1, the next 2, the next 3. You press the first and the third; the middle one is counted, not pressed.'], keys: [60, 64], lab: { 60: 'C4', 62: 'D4', 64: 'E4' }, num: { 60: 1, 62: 2, 64: 3 } },
  semitone: { ru: ['Полутон', 'Полутон — соседняя клавиша, чёрные тоже считаются. От C4 до D4 два полутона, от C4 до C♯4 один.'], en: ['Semitone', 'A semitone is the very next key, black keys count too. C4 to D4 is two semitones, C4 to C♯4 is one.'], keys: [60, 61], lab: { 60: 'C4', 61: 'C♯4' }, num: { 61: 1 } },
  major: { ru: ['Большая', 'Большая терция — четыре полутона: от C4 до E4. Звучит светло.'], en: ['Major', 'A major third is four semitones: C4 to E4. It sounds bright.'], keys: [60, 64], lab: { 60: 'C4', 64: 'E4' }, num: { 61: 1, 62: 2, 63: 3, 64: 4 } },
  minor: { ru: ['Малая', 'Малая терция — три полутона: от C4 до E♭4. Звучит мягко, грустно.'], en: ['Minor', 'A minor third is three semitones: C4 to E♭4. It sounds soft and a little sad.'], keys: [60, 63], lab: { 60: 'C4', 63: 'E♭4' }, num: { 61: 1, 62: 2, 63: 3 } },
  triad: { ru: ['Трезвучие', 'Трезвучие — три ноты вместе: корень, терция и квинта. C-E-G — мажорное, C-E♭-G — минорное.'], en: ['Triad', 'A triad is three notes together: root, third and fifth. C-E-G is major, C-E♭-G is minor.'], keys: [60, 64, 67], lab: { 60: 'C4', 64: 'E4', 67: 'G4' }, num: {} },
  root: { ru: ['Корень', 'Корень — нота, от которой строим аккорд или интервал. В аккорде C это C, самая нижняя нота.'], en: ['Root', 'The root is the note you build the chord or interval from. In a C chord it is C, the lowest note.'], keys: [60], lab: { 60: 'C4' }, num: {} },
  octave: { ru: ['Октава', 'Октава — ближайшая нота с той же буквой, восемь букв: C D E F G A B C. На клавиатуре это 12 полутонов.'], en: ['Octave', 'An octave is the next note with the same letter, eight letters: C D E F G A B C. On the keyboard it is 12 semitones.'], keys: [60, 72], lab: { 60: 'C4', 72: 'C5' }, num: {} },
  bar: { ru: ['Такт', 'Такт — один отрезок между двумя чёрточками на нотном стане. В нём столько долей, сколько показывает размер, например 4.'], en: ['Bar', 'A bar is one stretch between two vertical lines on the staff. It holds as many beats as the time signature says, for example 4.'], keys: [], lab: {}, num: {} },
  beat: { ru: ['Доля', 'Доля — один удар пульса, как шаг при ходьбе. Метроном щёлкает на каждую долю: раз, два, три, четыре.'], en: ['Beat', 'A beat is one pulse, like a step when you walk. The metronome clicks on every beat: one, two, three, four.'], keys: [], lab: {}, num: {} },
  rest: { ru: ['Пауза', 'Пауза — доля, в которую не играем. Она считается, как нота: считаем вслух и держим тишину.'], en: ['Rest', 'A rest is a beat where you do not play. It counts like a note: count it aloud and keep the silence.'], keys: [], lab: {}, num: {} },
  clef: { ru: ['Ключ', 'Ключ — знак в начале стана. Скрипичный ключ: верхний стан, обычно правая рука, вокруг линии G4. Басовый: нижний стан, левая рука, вокруг линии F3.'], en: ['Clef', 'A clef is the sign at the start of a staff. Treble: the top staff, usually the right hand, curls around the G4 line. Bass: the bottom staff, left hand, two dots around the F3 line.'], keys: [67, 53], lab: { 67: 'G4', 53: 'F3' }, num: {} },
};
export const TERM_IDS = Object.keys(TERMS);

/* ---------- one entry per exercise ---------- */
// ru / en = [title, what to do, what for]; terms = shown first once; ivl = 'interval lesson' (steps with the keyboard)
const E = (ru, en, terms = [], extra = {}) => ({ ru, en, terms, ...extra });
export const ENTRIES = {
  note: E(['Найти ноту', 'Нажми клавишу с этой буквой. Октава любая. Белые клавиши — C D E F G A B; ищи по чёрным клавишам: C стоит слева от двух чёрных.', 'Чтобы находить ноты на клавиатуре не глядя.'], ['Find the note', 'Press a key with this letter, any octave. White keys are C D E F G A B; look at the black keys: C is left of the group of two.', 'So you find notes on the keyboard without searching.']),
  pitch: E(['Найти точную клавишу', 'Нажми именно эту клавишу: и букву, и октаву. C4 — ближайшая к середине клавиатуры.', 'Чтобы знать, где ноты лежат на самом деле, а не «где-то».'], ['Find the exact key', 'Press exactly this key: the letter and the octave. C4 is the C nearest the middle of the keyboard.', 'So you know where notes really are, not just "somewhere".']),
  staff: E(['Нота на нотоносце', 'Посмотри, на какой линии или между какими линиями стоит нота, и нажми эту клавишу. Выше на стане — правее на клавиатуре.', 'Чтобы читать ноты и сразу находить клавишу.'], ['Note on the staff', 'See which line or space the note sits on and press that key. Higher on the staff is further right on the keyboard.', 'So you can read notes and find the key at once.'], ['clef']),
  hands: E(['Одна нота двумя руками', 'Левая рука берёт нижнюю клавишу, правая — верхнюю, обе с этой буквой, две октавы подряд.', 'Чтобы руки знали одну и ту же ноту в разных местах.'], ['One note, two hands', 'Left hand takes the lower key, right hand the higher one, both with this letter, two octaves apart.', 'So both hands know the same note in different places.'], ['octave']),
  interval: E(['Интервал', 'Играем две ноты. Считаем буквы: первая нота — 1. Потом смотрим, сколько полутонов — так узнаём большой или малый.', 'Интервалы помогают быстрее читать ноты, находить аккорды и двигать пальцы.'], ['Interval', 'You play two notes. Count letters: the first note is 1. Then count semitones to tell major from minor.', 'Intervals help you read notes faster, find chords and move your fingers.'], ['interval', 'semitone'], { ivl: true }),
  chord: E(['Аккорд', 'Нажми все ноты аккорда вместе, одним движением. Октава и порядок любые.', 'Аккорды — это основа аккомпанемента левой руки.'], ['Chord', 'Press all the notes of the chord together, in one move. Any octave, any order.', 'Chords are the base of the left-hand accompaniment.'], ['triad', 'root']),
  prog: E(['Последовательность аккордов', 'Сыграй аккорды по очереди, как в подсказке: каждый нажимается вместе, потом переходи к следующему.', 'Так строится аккомпанемент почти любой песни.'], ['Chord progression', 'Play the chords one after another as shown: each one together, then move on to the next.', 'This is how the accompaniment of almost any song is built.'], ['triad']),
  bthird: E(['Терция', 'Нажми вместе первую ноту и ту, что на терцию выше: три буквы, средняя считается, но не нажимается.', 'Из терций строятся аккорды.'], ['Third', 'Press together the first note and the one a third above: three letters, the middle one is counted, not pressed.', 'Chords are built from thirds.'], ['interval', 'third'], { ivl: true }),
  bfifth: E(['Квинта', 'Нажми вместе первую ноту и ту, что на квинту выше: пять букв, три между ними считаются, но не нажимаются.', 'Корень и квинта — основа любого аккорда.'], ['Fifth', 'Press together the first note and the one a fifth above: five letters, the three between are counted, not pressed.', 'Root and fifth are the base of every chord.'], ['interval'], { ivl: true }),
  boctave: E(['Октава', 'Нажми вместе первую ноту и ближайшую с той же буквой выше: восемь букв.', 'Октавы удваивают мелодию и бас.'], ['Octave', 'Press together the first note and the nearest one above with the same letter: eight letters.', 'Octaves double a melody or a bass.'], ['octave'], { ivl: true }),
  bthirds: E(['Большая или малая терция', 'Нажми вместе первую ноту и терцию выше. Большая — четыре полутона, малая — три; чёрные клавиши считаются.', 'Большая терция делает аккорд светлым, малая — мягким.'], ['Major or minor third', 'Press together the first note and the third above. Major is four semitones, minor is three; black keys count.', 'A major third makes a chord bright, a minor third makes it soft.'], ['third', 'semitone', 'major', 'minor'], { ivl: true }),
  btriad: E(['Трезвучие', 'Нажми три ноты вместе: корень, терцию и квинту. Малая терция делает аккорд минорным.', 'Так руки учатся находить основные аккорды.'], ['Triad', 'Press three notes together: root, third and fifth. A minor third makes the chord minor.', 'This is how your hands learn the basic chords.'], ['triad', 'root', 'third']),
  htone: E(['Ноты аккорда', 'Нажимай ноты аккорда по одной, снизу вверх: корень, терция, квинта. Потом все вместе.', 'Сначала понять из чего аккорд, потом играть целиком.'], ['Notes of the chord', 'Press the notes of the chord one by one from the bottom: root, third, fifth. Then all together.', 'First see what the chord is made of, then play it whole.'], ['triad', 'root']),
  hshape: E(['Форма аккорда', 'Покажи аккорд в нужном месте клавиатуры: ноты те же, положение рук другое.', 'Чтобы рука знала, как выглядит аккорд в разных местах.'], ['Chord shape', 'Show the chord at the place on the keyboard that is asked: same notes, different hand position.', 'So your hand knows how a chord looks in different places.'], ['triad']),
  hchord: E(['Аккорд по названию', 'Прочитай название аккорда и нажми все его ноты вместе.', 'Названия аккордов — язык, на котором записаны песни.'], ['Chord by name', 'Read the chord name and press all its notes together.', 'Chord names are the language songs are written in.'], ['triad', 'root']),
  // screens (drills): the same three lines, shown by "?" on the exercise itself
  read: E(['Читать ноты', 'Смотри на нотоносец и нажимай кнопку с буквой этой ноты.', 'Чтобы привыкнуть к нотам на стане, пока руки заняты чем-то другим.'], ['Read notes', 'Look at the staff and tap the button with the letter of that note.', 'To get used to notes on the staff while your hands do something else.'], ['clef']),
  feel: E(['Играть наощупь', 'Экран клавиатуры скрыт. Слушай шаг метронома и нажимай следующую клавишу вовремя, ориентируясь по рукам.', 'Чтобы пальцы находили клавиши без взгляда на них.'], ['By feel', 'The keyboard on the screen is hidden. Follow the metronome and press the next key on time, going by your hands.', 'So your fingers find keys without looking at them.'], ['beat']),
  beat: E(['Аккорды по долям', 'Меняй аккорды на каждую долю метронома: пока щёлкает, рука уже идёт к следующему.', 'Так в песне аккорды меняются без остановки.'], ['Chords on the beat', 'Change chords on the beat of the metronome: while it clicks your hand is already going to the next one.', 'This is how chords change in a song without stopping.'], ['beat', 'triad']),
  rhy: E(['Ритм', 'Слушай и смотри на такт, потом нажимай любую клавишу в такт с долями. Важно время, а не ноты.', 'Чтобы чувствовать ритм отдельно от нот.'], ['Rhythm', 'Listen and look at the bar, then press any key in time with the beats. Timing matters, not the notes.', 'So you feel rhythm apart from notes.'], ['bar', 'beat', 'rest']),
  rcx: E(['Курс ритма', 'Урок за уроком: сначала слушаешь, потом выбираешь, повторяешь, читаешь и играешь сам. Считай доли вслух.', 'Чтобы научиться играть в ритме с метрономом с нуля.'], ['Rhythm course', 'Lesson by lesson: you listen, pick, echo, read and then play alone. Count the beats aloud.', 'To learn to play in time with a metronome from zero.'], ['bar', 'beat', 'rest']),
  shift: E(['Смена позиции', 'Рука стоит на одной позиции из пяти клавиш. Перейди на новую, не глядя, и нажми клавишу, на которую показывает задание.', 'Мелодии выходят за пять клавиш, нужно уметь переставлять руку.'], ['Hand shifts', 'Your hand sits on a five-key position. Move to the new one without looking and press the key the task asks for.', 'Melodies go beyond five keys; you need to move your hand.']),
  moves: E(['Шаги и прыжки', 'Следующая нота — шаг (соседняя клавиша), прыжок или та же. Нажми её, ориентируясь по расстоянию.', 'Так рука привыкает к расстояниям, а не к названиям.'], ['Steps and skips', 'The next note is a step (the next key), a skip or the same one. Press it by the distance.', 'So your hand gets used to distances, not names.']),
  chfeel: E(['Аккорды наощупь', 'Сыграй аккорд целиком, не глядя на клавиатуру: форма руки та же в любом месте.', 'Чтобы левая рука знала аккорды без взгляда.'], ['Chords by feel', 'Play the whole chord without looking at the keyboard: the hand shape is the same everywhere.', 'So the left hand knows chords without looking.'], ['triad']),
  readp: E(['Читать на фортепиано', 'Нота показана на стане, нажми клавишу на фортепиано. Идёт отрезок из нескольких нот подряд.', 'Чтобы чтение нот стало игрой, а не угадыванием.'], ['Read on the piano', 'The note is on the staff; press its key on the piano. A short run of notes comes in a row.', 'So reading becomes playing, not guessing.'], ['clef']),
  sread: E(['Курс нотоносца', 'Нота на стане — найди её клавишу. Подсказки уходят по мере того, как нота выучена.', 'Чтобы читать ноты с нуля.'], ['Staff course', 'A note on the staff: find its key. The help fades as the note is learned.', 'To learn reading notes from zero.'], ['clef']),
  check: E(['Проверка за минуту', 'Одна минута: как можно больше заданий без подсказок. Это проверка, а не урок: ошибки не страшны.', 'Чтобы увидеть, что уже получается само.'], ['One minute check', 'One minute: as many tasks as you can, without hints. This is a check, not a lesson: mistakes do not matter.', 'To see what already comes by itself.']),
  // the song screen (0.55.0, thread G): one entry per mode; the "?" in its top bar opens the one of the mode on screen
  songn: E(['Учить: ноты на экране', 'Ноты и пальцы показаны на линейке. Играй по одной ноте, как они идут: следующая нота ждёт тебя. Ошибка не останавливает, просто нажми верную клавишу.', 'Чтобы сначала увидеть и привыкнуть к нотам, а потом играть их по памяти.'], ['Learn: notes on screen', 'The notes and fingers are on the line. Play them one after another: the next note waits for you. A wrong key does not stop you, just press the right one.', 'So you first see the notes and get used to them, then play them from memory.'], ['bar']),
  songc: E(['Учить: по памяти', 'Тех же нот на экране нет. Играй такты по памяти. «Подсказка» показывает одну ноту, но такой заход не считается.', 'Чтобы проверить, что ноты уже в руках, а не только на экране.'], ['Learn: from memory', 'The notes are not on screen. Play the bars from memory. "Hint" shows one note, but a run with a hint does not count.', 'So you check the notes are in your hands, not only on the screen.'], ['bar']),
  songf: E(['Поток: в своём темпе', 'Играй как удобно, с любого такта. Курсор идёт за руками, ничего не ждёт и не останавливает. Можно вернуться назад или пропустить такт. После прохода видно ноты, ритм и места, где была пауза.', 'Чтобы научиться играть не останавливаясь, прежде чем включать метроном.'], ['Flow: your own tempo', 'Play as you like, from any bar. The cursor follows your hands; nothing waits and nothing stops you. You can go back or leave a bar out. After the pass you see the notes, the rhythm and where you paused.', 'So you learn to play on without stopping before a metronome is added.'], ['bar']),
  songr: E(['Играть: ритм', 'Строка движется, играй каждую ноту в её долю. Оценивается время: вовремя, рано, поздно, длина ноты, темп.', 'Чтобы ноты стали музыкой, а не последовательностью нажатий.'], ['Perform: rhythm', 'The line moves; play each note on its beat. Timing is graded: on time, early, late, note length, tempo.', 'So the notes become music, not a row of key presses.'], ['beat', 'bar']),
  songp: E(['Играть: по памяти', 'Без нот на экране и без остановок: сыграй отрывок или всю пьесу в темпе. Это проверка, ошибки не страшны.', 'Чтобы увидеть, можешь ли ты сыграть пьесу сам.'], ['Perform: from memory', 'No notes on screen and no stops: play a section or the whole piece in tempo. It is a check, mistakes do not matter.', 'To see whether you can play the piece on your own.'], ['beat']),
  keys: E(['Курс клавиатуры', 'Найди клавишу: сначала с подсказкой, потом без. Подсказки уходят, когда клавиша выучена.', 'Чтобы с нуля выучить клавиатуру.'], ['Keyboard course', 'Find the key: first with a hint, later without. The hints fade as the key is learned.', 'To learn the keyboard from zero.']),
};

/* ---------- which entry belongs to a task or a screen ---------- */
export function typeOf(task) {
  if (!task || !task.key) return null;
  const k = task.key;
  if (k.startsWith('staff:')) return 'staff';
  if (k.startsWith('hands:')) return 'hands';
  if (k.startsWith('pitch:')) return 'pitch';
  if (k.startsWith('note:')) return 'note';
  if (k.startsWith('int:')) return 'interval';
  if (k.startsWith('prog:')) return 'prog';
  if (k.startsWith('build:')) {
    const w = k.slice(6).split('@')[0];
    return { third: 'bthird', fifth: 'bfifth', octave: 'boctave', 'third-major': 'bthirds', 'third-minor': 'bthirds', triad: 'btriad' }[w] || null;
  }
  if (task.h === 'tone' || /^htone:/.test(task.rep || '')) return 'htone';
  if (task.h === 'shape' || /^hshape:/.test(task.rep || '')) return 'hshape';
  if (task.h === 'chord' || /^hchord:/.test(task.rep || '')) return 'hchord';
  if (k.startsWith('chord:')) return 'chord';
  return null;
}
const SCREEN = { song: 'songn', train: null, read: 'read', feel: 'feel', beat: 'beat', rhy: 'rhy', rcx: 'rcx', shift: 'shift', moves: 'moves', chfeel: 'chfeel', readp: 'readp', sread: 'sread', srintro: 'sread', check: 'check', keys: 'keys' };
export const EXPLAIN_SCREENS = Object.keys(SCREEN);
// song: the mode on screen decides (n Learn, c from memory, r Rhythm, p Performance); `task` is the mode word there
const SONG_TYPE = { notes: 'songn', recall: 'songc', rhythm: 'songr', perf: 'songp', flow: 'songf' };
export const screenType = (screen, task) => (screen === 'train' ? typeOf(task) : screen === 'song' ? SONG_TYPE[task] || 'songn' : SCREEN[screen] || null);
export const entryOf = (id) => ENTRIES[id] || null;
export const pickLang = (pair, lang) => pair[lang === 'en' ? 'en' : 'ru'];

/* ---------- term gate ---------- */
export const emptyExplain = () => ({ seen: {}, lang: 'ru', help: {} });
export function termsFor(id) { const e = ENTRIES[id]; return e ? e.terms.filter((t) => TERMS[t]) : []; }
export const unseenTerms = (X, id) => termsFor(id).filter((t) => !(X && X.seen && X.seen[t]));
export function markSeen(X, terms, now = Date.now()) { X.seen = X.seen || {}; for (const t of [].concat(terms)) if (TERMS[t] && !X.seen[t]) X.seen[t] = now; return X; }
// Restore and backups: seen terms are the union (earliest time), the language and help levels keep the local value.
export function mergeExplain(a, b) {
  if (!a && !b) return null;
  const out = emptyExplain(), x = a || {}, y = b || {};
  out.lang = x.lang || y.lang || 'ru';
  for (const src of [y, x]) for (const [t, v] of Object.entries(src.seen || {})) if (TERMS[t] && Number.isFinite(v)) out.seen[t] = out.seen[t] ? Math.min(out.seen[t], v) : v;
  for (const src of [y, x]) for (const [k, v] of Object.entries(src.help || {})) if (Number.isFinite(v)) out.help[k] = Math.max(out.help[k] || 0, Math.max(0, Math.min(4, v)));
  return out;
}
// The five help levels move like the keyboard course: a right turn goes one level on, two wrong turns in a row one back.
export function nextHelp(h, ok, wrongRow = 0) { return ok ? Math.min(4, h + 1) : wrongRow >= 2 ? Math.max(0, h - 1) : h; }

/* ---------- the lesson of "? I don't understand" ---------- */
const mname = (m) => { return noteName(m, 'sharp'); };
// For interval-like tasks: root midi r, letters n, semitones s, up. Returns { h, steps, why, bad(), good, turn }.
export function ivlParams(task) {
  if (!task) return { r: 60, n: 3, s: 4, up: true, mode: 'tog', kinds: 'third' };
  const id = typeOf(task);
  if (id === 'interval' && task.staff && task.staff.length === 2) { const [a, b] = [task.staff[0].m, task.staff[1].m]; return { r: a, s: Math.abs(b - a), n: INTERVALS[Math.abs(b - a)].steps + 1, up: b > a, mode: 'tog', kinds: 'int' }; }
  const st = (task.steps || []).find((s) => s.ids && s.ids.length === 2);
  if (st) { const [a, b] = st.ids; const s = Math.abs(b - a); return { r: Math.min(a, b), s, n: (INTERVALS[s] || INTERVALS[4]).steps + 1, up: true, mode: 'tog', kinds: id }; }
  return { r: 60, n: 3, s: 4, up: true, mode: 'tog', kinds: 'third' };
}

// lesson for an interval-like task; the key range of the keyboard is [lo, hi]
function ivlLesson(task, lang) {
  const p = ivlParams(task), ru = lang !== 'en', up = p.up;
  const r = p.r, t = up ? r + p.s : r - p.s, a = Math.min(r, t), b = Math.max(r, t);
  const first = up ? r : t;
  const white = isWhite(a) && isWhite(b);
  const all = []; // the keys counted by letters
  for (let m = a; m <= b; m++) if (isWhite(m)) all.push(m);
  const nums = Object.fromEntries(all.map((m, i) => [m, i + 1]));
  const lab = { [a]: mname(a), [b]: mname(b), ...(all.length <= 8 ? Object.fromEntries(all.map((m) => [m, mname(m)])) : {}) };
  const semis = Object.fromEntries(Array.from({ length: b - a }, (_, i) => [a + i + 1, i + 1]));
  const word = INTERVALS[p.s] ? INTERVALS[p.s].name : '';
  const nm = (m) => mname(m);
  const wordRu = ruName(p.s);
  const h = ru ? 'Что такое ' + (p.n === 3 ? 'терция' : p.n === 5 ? 'квинта' : p.n === 8 ? 'октава' : 'интервал') : 'What ' + (p.n === 3 ? 'a third' : p.n === 5 ? 'a fifth' : p.n === 8 ? 'an octave' : 'an interval') + ' is';
  const run = all.map((m) => nm(m) + ' = ' + nums[m]).join(', ');
  const steps = [
    { title: ru ? 'Считаем буквы' : 'Count the letters', marks: { [a]: 'tgt', [b]: 'tgt', ...Object.fromEntries(all.filter((m) => m !== a && m !== b).map((m) => [m, 'mid'])) }, nums, labels: lab,
      text: ru ? (p.n + ' ' + lettersRu(p.n) + ': ' + run + '. Нажимать нужно только первую и последнюю клавиши. Средние мы считаем, но не нажимаем.') : (p.n + ' letters: ' + run + '. Press only the first and the last key. The ones between are counted, not pressed.') },
    { title: ru ? 'Считаем полутона' : 'Count the semitones', marks: { [a]: 'tgt', [b]: 'tgt', ...Object.fromEntries(Object.keys(semis).map(Number).filter((m) => m !== b).map((m) => [m, 'mid'])) }, nums: semis, labels: { [a]: mname(a), [b]: mname(b) },
      text: ru ? ('Полутон — соседняя клавиша, чёрные тоже считаются. От ' + nm(a) + ' до ' + nm(b) + ' ' + p.s + ' ' + plRu(p.s) + ': это ' + wordRu + '.') : ('A semitone is the very next key, black keys count too. ' + nm(a) + ' to ' + nm(b) + ' is ' + p.s + ' semitone' + (p.s === 1 ? '' : 's') + ': a ' + word + '.') },
    { title: ru ? 'Как это звучит' : 'How it sounds', marks: { [a]: 'tgt', [b]: 'tgt' }, nums: {}, labels: { [a]: mname(a), [b]: mname(b) }, play: [{ id: 'seq', ids: [a, b], gap: 520, label: ru ? 'По очереди' : 'One after the other' }, { id: 'tog', ids: [a, b], gap: 0, label: ru ? 'Вместе' : 'Together' }],
      text: ru ? 'По очереди: сначала ' + nm(a) + ', потом ' + nm(b) + ', так идёт мелодия. Вместе: обе клавиши сразу, так строится аккорд.' : 'One after the other: ' + nm(a) + ', then ' + nm(b) + '. That is how a melody moves. Together: both keys at once. That is how a chord is built.' },
    { title: ru ? 'Попробуй' : 'Your turn', turn: { ids: [a, b], first, second: first === a ? b : a, together: true }, marks: {}, nums: {}, labels: {},
      text: ru ? 'Нажми ' + nm(a) + ' и ' + nm(b) + ' вместе. Это ' + wordRu + (up ? ' вверх' : ' вниз') + '.' : 'Press ' + nm(a) + ' and ' + nm(b) + ' together. This is a ' + word + (up ? ' up' : ' down') + '.' },
  ];
  const why = ru ? 'Зачем: интервалы помогают быстрее читать ноты, находить аккорды, перемещать пальцы по клавиатуре и подбирать мелодии на слух.' : 'What for: intervals help you read notes faster, find chords, move your fingers on the keyboard and pick out tunes by ear.';
  return { h, steps, why, lo: Math.max(21, a - 2), hi: Math.min(108, b + 3), ids: [a, b], white, bad: (played) => badLine(task, p, played, lang), good: ru ? 'Верно: ' + nm(a) + ' + ' + nm(b) + ', ' + wordRu + '.' : 'Right: ' + nm(a) + ' + ' + nm(b) + ', a ' + word + '.' };
}
const plRu = (n) => (n % 10 === 1 && n % 100 !== 11 ? 'полутон' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'полутона' : 'полутонов');
const RU_INT = { 1: 'малая секунда', 2: 'большая секунда', 3: 'малая терция', 4: 'большая терция', 5: 'чистая кварта', 6: 'тритон', 7: 'чистая квинта', 8: 'малая секста', 9: 'большая секста', 10: 'малая септима', 11: 'большая септима', 12: 'октава' };
export const ruName = (s) => RU_INT[s] || '';
// the mistake line for a wrong key of an interval task: what was played, how many letters it is, what was asked
function badLine(task, p, played, lang) {
  const ru = lang !== 'en';
  const r = p.r, t = p.up ? p.r + p.s : p.r - p.s;
  const o = (played || []).filter((m) => m !== r && m !== t).pop();
  if (o == null) return ru ? 'Нужны обе клавиши: ' + mname(Math.min(r, t)) + ' и ' + mname(Math.max(r, t)) + '.' : 'Both keys are needed: ' + mname(Math.min(r, t)) + ' and ' + mname(Math.max(r, t)) + '.';
  const lo = Math.min(r, o), hi = Math.max(r, o);
  let n = 0; for (let m = lo; m <= hi; m++) if (isWhite(m)) n++;
  const s = Math.abs(o - r);
  const pair = mname(Math.min(r, o)) + ' и ' + mname(Math.max(r, o)), pairEn = mname(Math.min(r, o)) + ' and ' + mname(Math.max(r, o));
  const nameRu = s >= 1 && s <= 12 ? ruName(s) : '', nameEn = INTERVALS[s] ? INTERVALS[s].name : '';
  const want = ru ? 'Нужна ' + wordRuOf(p.n) + ': ' + p.n + ' ' + lettersRu(p.n) + '.' : 'We need a ' + ordinal(p.n) + ': ' + p.n + ' letters.';
  const cause = causeOf(task, [o]);
  if (cause === 'direction') return ru ? 'Ты нажал ' + mname(o) + ': это ' + (p.up ? 'ниже' : 'выше') + ' первой ноты. Строй ' + (p.up ? 'вверх, вправо' : 'вниз, влево') + '.' : 'You pressed ' + mname(o) + ': that is ' + (p.up ? 'below' : 'above') + ' the first note. Build ' + (p.up ? 'up, to the right' : 'down, to the left') + '.';
  if (cause === 'black' && task && task.kind === 'build') return ru ? 'Ты нажал ' + pair + ': ' + mname(o) + ' — чёрная клавиша. Здесь только белые. ' + want : 'You pressed ' + pairEn + ': ' + mname(o) + ' is a black key. White keys only here. ' + want;
  if (cause === 'sign') return ru ? 'Ты нажал ' + pair + ': это ' + nameRu + ' (' + s + ' ' + plRu(s) + '). Буквы верные, полутонов нужно ' + p.s + '.' : 'You pressed ' + pairEn + ': that is a ' + nameEn + ' (' + s + ' semitones). The letters are right, the semitones should be ' + p.s + '.';
  return ru ? 'Ты нажал ' + pair + ': это ' + (nameRu || n + ' ' + lettersRu(n)) + ' — ' + n + ' ' + lettersRu(n) + '. ' + want : 'You pressed ' + pairEn + ': that is ' + (nameEn ? 'a ' + nameEn + ': ' : '') + n + ' letters. ' + want;
}
const lettersRu = (n) => (n === 1 ? 'буква' : n < 5 ? 'буквы' : 'букв');
const wordRuOf = (n) => ({ 2: 'секунда', 3: 'терция', 4: 'кварта', 5: 'квинта', 6: 'секста', 7: 'септима', 8: 'октава' }[n] || 'другая');

// the generic lesson: what to do, what for, then the keys of this very task
function plainLesson(id, task, lang) {
  const e = ENTRIES[id], [h, what, why] = pickLang(e, lang), ru = lang !== 'en';
  const ids = task && task.steps ? [...new Set(task.steps.flatMap((s) => s.ids || []))].filter((m) => m >= 21 && m <= 108) : [];
  const exact = task && task.steps && task.steps.some((s) => s.exact);
  const marks = exact ? Object.fromEntries(ids.map((m) => [m, 'tgt'])) : {};
  const lab = exact ? Object.fromEntries(ids.map((m) => [m, mname(m)])) : {};
  const steps = [{ title: ru ? 'Что делать' : 'What to do', text: what, kb: false, marks: {}, nums: {}, labels: {} }, { title: ru ? 'Зачем' : 'What for', text: why, kb: false, marks: {}, nums: {}, labels: {} }];
  if (ids.length && exact) steps.push({ title: ru ? 'Покажу' : 'Example', text: ru ? 'Так выглядит ответ на это задание.' : 'This is the answer to this very task.', marks, nums: {}, labels: lab, play: [{ id: 'ans', ids, gap: ids.length > 1 && task.steps.length > 1 ? 480 : 0, label: ru ? 'Послушать' : 'Listen' }] });
  const lo = ids.length ? Math.max(21, Math.min(...ids) - 3) : 60, hi = ids.length ? Math.min(108, Math.max(...ids) + 3) : 72;
  return { h, steps, why: '', lo: Math.min(lo, hi - 11), hi, ids, bad: () => '', good: '' };
}
export function lessonFor(id, task, lang = 'ru') {
  const e = ENTRIES[id];
  if (!e) return null;
  return e.ivl ? ivlLesson(task, lang) : plainLesson(id, task, lang);
}
// An intro card of one term (the gate): the same sheet shape, one step.
export function termLesson(term, lang = 'ru') {
  const T = TERMS[term];
  if (!T) return null;
  const [h, text] = pickLang(T, lang);
  const ks = T.keys.length ? T.keys : [];
  const lo = ks.length ? Math.max(21, Math.min(...ks, ...Object.keys(T.num).map(Number)) - 2) : 60, hi = ks.length ? Math.max(...ks, ...Object.keys(T.num).map(Number)) + 3 : 72;
  return { h, steps: [{ title: h, text, kb: ks.length > 0, marks: Object.fromEntries(ks.map((m) => [m, 'tgt'])), nums: T.num, labels: T.lab, play: ks.length > 1 ? [{ id: 'tog', ids: ks, gap: 0, label: lang === 'en' ? 'Listen' : 'Послушать' }] : undefined }], why: '', lo, hi: Math.max(hi, lo + 11), ids: ks, bad: () => '', good: '' };
}
// Keys lit and labelled in the "Your turn" step for a help level 0..4. got = keys pressed so far.
export function turnView(turn, help, got = [], bad = []) {
  const [a, b] = turn.ids, st = {}, lb = {}, nm = {};
  if (help === 0) { st[a] = 'tgt'; st[b] = 'tgt'; lb[a] = mname(a); lb[b] = mname(b); }
  else if (help === 1) { st[a] = 'tgt'; st[b] = 'tgt'; }
  else if (help === 2) st[a] = 'tgt';
  else if (help === 3) lb[turn.first] = mname(turn.first);
  for (const m of got) st[m] = turn.ids.includes(m) ? 'ok' : 'bad';
  for (const m of bad) st[m] = 'bad';
  return { marks: st, labels: lb, nums: nm };
}
export const helpNote = (help, lang = 'ru') => (lang === 'en' ? ['Both keys are lit and named.', 'Both keys are lit.', 'The first key is lit; find the second.', 'Only the first key is named; find the second.', 'No help: this is the check.'] : ['Обе клавиши подсвечены и подписаны.', 'Обе клавиши подсвечены.', 'Первая клавиша подсвечена, найди вторую.', 'Подписана только первая клавиша, найди вторую.', 'Без подсказок: это проверка.'])[help] || '';
