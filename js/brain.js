// ======================================================================
// 0. НАСТРОЙКИ ЭФФЕКТОВ — можно выключать и подкручивать
// ======================================================================
const FX = {
    typewriter: true,    // текст печатается по буквам (тап по экрану — показать сразу)
    typeCharMs: 22,      // скорость печати: мс на один символ
    typeMaxMs: 1500,     // длинные реплики печатаются не дольше этого времени
    leaveMs: 270,        // сколько баблы улетают после выбора ответа (держи равным bubblePick в style.css)
    startDelayMs: 250,   // пауза между «Играть» и первым кадром
    vibrate: true        // лёгкая вибрация на телефонах (где поддерживается)
};

// Если в системе включено «уменьшить движение» — анимации отключаются
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

// ======================================================================
// 1. ХРАНИЛИЩЕ ДАННЫХ СЮЖЕТА
// ======================================================================
let storyData = {};

// ======================================================================
// 2. ССЫЛКИ НА DOM-ЭЛЕМЕНТЫ
// ======================================================================
const ui = {
    speaker: document.getElementById('speaker-name'),
    text: document.getElementById('story-text'),
    image: document.getElementById('scene-image'),
    scroll: document.getElementById('scroll-area'),
    choices: document.getElementById('choices-container'),
    audio: document.getElementById('voice-player'),
    bgm: document.getElementById('bgm-player'),
    startOverlay: document.getElementById('start-overlay'),
    container: document.querySelector('.game-container'),
    overlay: document.getElementById('effect-overlay')
};

// Состояние, которое нужно между кадрами
let sceneToken = 0;          // защита от «устаревших» колбэков при быстрой смене кадров
let isLeaving = false;       // баблы улетают — клики пока игнорируем
let inputLockUntil = 0;      // короткая блокировка кликов после тапа «допечатать»
let currentImageSrc = '';    // чтобы не анимировать ту же картинку заново
let revealTimer = null;      // таймер печати текста
let revealFinish = null;     // функция «допечатать сразу» (есть только пока текст печатается)
let effectTimer = null;      // таймер уборки спецэффекта

// ======================================================================
// ХЕЛПЕРЫ
// ======================================================================

// ХЕЛПЕР: ИСПРАВЛЕНИЕ ПУТИ К КАРТИНКЕ
function formatImagePath(path) {
    if (!path) return '';
    let result = path;
    if (!result.startsWith('images/') && !result.startsWith('/') && !result.startsWith('http')) {
        result = 'images/' + result;
    }
    if (!/\.(webp|png|jpg|jpeg|gif)$/i.test(result)) {
        result += '.webp';
    }
    return result;
}

// ХЕЛПЕР: ИСПРАВЛЕНИЕ ПУТИ К АУДИО
function formatAudioPath(path) {
    if (!path) return '';
    let result = path;
    if (!result.startsWith('audio/') && !result.startsWith('/') && !result.startsWith('http')) {
        result = 'audio/' + result;
    }
    if (!/\.(mp3|wav|ogg|oga|opus|m4a|webm)$/i.test(result)) {
        result += '.mp3';
    }
    return result;
}

// ХЕЛПЕР: СЛУЧАЙНОЕ ЧИСЛО
function rand(min, max) {
    return min + Math.random() * (max - min);
}

// ХЕЛПЕР: РАЗБИТЬ ТЕКСТ НА СИМВОЛЫ (эмодзи не рвём на части)
function splitGraphemes(text) {
    if (typeof Intl !== 'undefined' && Intl.Segmenter) {
        const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
        return Array.from(segmenter.segment(text), part => part.segment);
    }
    return Array.from(text);
}

// ХЕЛПЕР: ЗАДАТЬ CSS-ПЕРЕМЕННЫЕ ЭЛЕМЕНТУ
function setVars(el, vars) {
    for (const key in vars) {
        el.style.setProperty('--' + key, vars[key]);
    }
}

// ======================================================================
// 3. СПЕЦЭФФЕКТЫ
//    Имя эффекта пишется в story.json в поле "effect" нужного кадра.
//    Доступно: fire, blood, stink, confetti
// ======================================================================

// Частицы живут внутри слоя эффектов и удаляются вместе с ним
function spawnParticles(className, count, setup) {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i++) {
        const p = document.createElement('span');
        p.className = className;
        setup(p, i);
        frag.appendChild(p);
    }
    ui.overlay.appendChild(frag);
}

// Искры и угольки для огня
function spawnEmbers() {
    spawnParticles('ember', 48, el => setVars(el, {
        x: rand(0, 100).toFixed(1) + '%',
        dx: rand(-70, 70).toFixed(0) + 'px',
        rise: rand(35, 85).toFixed(0) + 'vh',
        size: rand(3, 8).toFixed(1) + 'px',
        dur: rand(0.9, 1.6).toFixed(2) + 's',
        delay: rand(0, 0.35).toFixed(2) + 's'
    }));
}

// Зелёные клубы вони
function spawnPuffs() {
    spawnParticles('puff', 9, el => setVars(el, {
        x: rand(0, 90).toFixed(1) + '%',
        dx: rand(-40, 40).toFixed(0) + 'px',
        size: rand(90, 170).toFixed(0) + 'px',
        dur: rand(1.4, 2.0).toFixed(2) + 's',
        delay: rand(0, 0.5).toFixed(2) + 's'
    }));
}

// Конфетти для победы
function spawnConfetti() {
    const colors = ['#ff4b45', '#ffd700', '#9d0000', '#150000', '#ff8a00', '#cc0000'];
    spawnParticles('confetti', 90, el => {
        const w = rand(6, 11);
        setVars(el, {
            x: rand(0, 100).toFixed(1) + '%',
            dx: rand(-120, 120).toFixed(0) + 'px',
            w: w.toFixed(1) + 'px',
            h: (w * rand(0.4, 1.6)).toFixed(1) + 'px',
            c: colors[Math.floor(Math.random() * colors.length)],
            rot: rand(360, 1080).toFixed(0) + 'deg',
            dur: rand(2.2, 3.6).toFixed(2) + 's',
            delay: rand(0, 1.2).toFixed(2) + 's'
        });
        if (Math.random() < 0.3) el.style.borderRadius = '50%';
    });
}

// Что делает каждый эффект:
//   cls       — класс на слое эффектов (цветные вспышки)
//   particles — функция, создающая частицы
//   buzz      — вибрация на телефоне (мс)
//   ms        — через сколько всё убирается
const EFFECTS = {
    fire:     { cls: 'effect-fire',   ms: 2100, particles: spawnEmbers,                buzz: [40, 30, 80] },
    blood:    { cls: 'effect-blood',  ms: 1600,                                         buzz: [90, 40, 120] },
    stink:    { cls: 'effect-stink',  ms: 2200, particles: spawnPuffs,                 buzz: [30, 50, 30] },
    confetti: {                       ms: 5200, particles: spawnConfetti,              buzz: [25, 40, 25, 40, 25] }
};

function buzz(pattern) {
    if (!FX.vibrate || !pattern || !navigator.vibrate) return;
    try { navigator.vibrate(pattern); } catch (e) { /* не страшно */ }
}

// Слой эффектов лежит прямо в <body>, поверх всей страницы
function setupEffectLayer() {
    if (ui.overlay && ui.overlay.parentElement !== document.body) {
        document.body.appendChild(ui.overlay);
    }
}

function clearEffects() {
    clearTimeout(effectTimer);
    if (ui.overlay) {
        ui.overlay.className = '';
        ui.overlay.innerHTML = '';
    }
}

// Вызывается на каждом кадре: старый эффект убираем, новый (если есть) запускаем
function triggerEffect(effectName) {
    clearEffects();

    const fx = EFFECTS[effectName];
    if (!fx || reduceMotion.matches || !ui.overlay) return;

    void ui.overlay.offsetWidth; // принудительный reflow, чтобы анимации стартовали заново

    if (fx.cls) ui.overlay.classList.add(fx.cls);
    if (fx.particles) fx.particles();

    buzz(fx.buzz);
    effectTimer = setTimeout(clearEffects, fx.ms);
}

// ======================================================================
// 4. ФОНОВАЯ МУЗЫКА И ЭКРАН-ЗАГЛУШКА «ИГРАТЬ»
// ======================================================================
function hideStartOverlay() {
    if (!ui.startOverlay) return;

    if (reduceMotion.matches) {
        ui.startOverlay.classList.add('hidden');
        return;
    }
    ui.startOverlay.classList.add('is-leaving');
    setTimeout(() => ui.startOverlay.classList.add('hidden'), 500);
}

function initBGM() {
    if (!ui.bgm) return;

    ui.bgm.volume = 0.2;
    ui.bgm.loop = true;

    ui.bgm.addEventListener('error', () => {
        console.error('BGM: ошибка загрузки аудиофайла — проверь путь и имя файла.', ui.bgm.error);
    });

    const beginGame = () => {
        hideStartOverlay();
        setTimeout(() => renderScene('start'), reduceMotion.matches ? 0 : FX.startDelayMs);
    };

    const startGameAction = () => {
        ui.bgm.play()
            .catch(e => console.log('Не удалось запустить аудио:', e))
            .then(beginGame);
    };

    if (ui.startOverlay) {
        ui.startOverlay.addEventListener('click', startGameAction, { once: true });
    }
}

// ======================================================================
// 5. ОТРИСОВКА КАДРА
// ======================================================================

// 5.1 Плашка спикера (выезжает слева при каждой реплике)
function renderSpeaker(name) {
    if (!name) {
        ui.speaker.classList.add('hidden');
        return;
    }

    ui.speaker.innerText = name;
    ui.speaker.classList.remove('hidden', 'tag-girl', 'tag-demon', 'tag-voice', 'tag-in');

    if (name === 'Девушка') {
        ui.speaker.classList.add('tag-girl');
    } else if (name === 'Демон') {
        ui.speaker.classList.add('tag-demon');
    } else {
        ui.speaker.classList.add('tag-voice');
    }

    void ui.speaker.offsetWidth;
    if (!reduceMotion.matches) ui.speaker.classList.add('tag-in');
}

// 5.2 Картинка (появляется после загрузки: вырастает снизу из линии, с лёгким размытием)
function renderImage(path) {
    if (!path) {
        ui.image.classList.add('hidden');
        currentImageSrc = '';
        return;
    }

    const src = formatImagePath(path);
    const wasHidden = ui.image.classList.contains('hidden');

    // Та же картинка, что и в прошлом кадре, — не дёргаем её
    if (src === currentImageSrc && !wasHidden) return;
    currentImageSrc = src;

    ui.image.classList.remove('img-in');
    ui.image.classList.add('img-wait');
    ui.image.classList.remove('hidden');

    const reveal = () => {
        ui.image.onload = null;
        ui.image.onerror = null;
        ui.image.classList.remove('img-wait');
        void ui.image.offsetWidth;
        if (!reduceMotion.matches) ui.image.classList.add('img-in');
    };

    ui.image.onload = reveal;
    ui.image.onerror = reveal;
    ui.image.src = src;

    if (ui.image.complete && ui.image.naturalWidth) reveal();
}

// 5.3 Озвучка кадра
function playVoice(path) {
    if (path) {
        ui.audio.src = formatAudioPath(path);
        ui.audio.currentTime = 0;
        ui.audio.play().catch(e => {
            console.log('Озвучка заблокирована или файл не найден:', e);
        });
    } else {
        ui.audio.pause();
    }
}

// 5.4 Текст: печатается по буквам. Когда допечатался (или по тапу) — вызываем onDone
function revealText(text, onDone) {
    clearTimeout(revealTimer);
    revealFinish = null;
    ui.text.classList.remove('is-skipped');

    if (!FX.typewriter || reduceMotion.matches || !text) {
        ui.text.innerText = text || '';
        onDone();
        return;
    }

    ui.text.textContent = '';

    const chars = splitGraphemes(text);
    const step = Math.min(FX.typeCharMs, FX.typeMaxMs / chars.length);
    const frag = document.createDocumentFragment();

    // Все буквы лежат в тексте сразу (невидимые), поэтому строки не «прыгают» при печати
    chars.forEach((ch, i) => {
        if (ch === '\n') {
            frag.appendChild(document.createElement('br'));
            return;
        }
        const span = document.createElement('span');
        span.className = 'ch';
        span.textContent = ch;
        span.style.animationDelay = Math.round(i * step) + 'ms';
        frag.appendChild(span);
    });
    ui.text.appendChild(frag);

    const finish = () => {
        clearTimeout(revealTimer);
        revealFinish = null;
        ui.text.classList.add('is-skipped');
        onDone();
    };

    revealFinish = finish;
    revealTimer = setTimeout(finish, chars.length * step + 300);
}

// 5.5 Баблы с ответами: вылетают снизу вверх по очереди и встают на место
function renderChoices(scene) {
    (scene.choices || []).forEach((choice, i) => {
        const btn = document.createElement('button');

        const typeClass = choice.type === 'say' ? 'btn-say' : (choice.type === 'act' ? 'btn-act' : '');
        const icon = choice.type === 'say' ? '💬' : (choice.type === 'act' ? '⚡' : '');

        btn.className = `btn bubble ${typeClass}`;
        btn.style.setProperty('--i', i);
        btn.innerHTML = `<span>${icon}</span><span class="btn-text">${choice.text}</span>`;

        btn.addEventListener('click', () => chooseOption(btn, choice.target));
        ui.choices.appendChild(btn);
    });
}

// 5.6 Выбор ответа: выбранный бабл «отправляется» вверх, остальные уходят вниз
function chooseOption(btn, target) {
    if (isLeaving || performance.now() < inputLockUntil) return;
    isLeaving = true;

    if (reduceMotion.matches) {
        renderScene(target);
        return;
    }

    btn.classList.add('is-picked');
    ui.choices.classList.add('is-leaving');
    setTimeout(() => renderScene(target), FX.leaveMs);
}

// 5.7 Главная функция отрисовки кадра
function renderScene(sceneId) {
    const scene = storyData[sceneId];

    if (!scene) {
        console.error(`Кадр "${sceneId}" не найден в storyData!`);
        // Возвращаем кнопки, чтобы игра не зависла
        isLeaving = false;
        ui.choices.classList.remove('is-leaving');
        return;
    }

    const token = ++sceneToken;
    isLeaving = false;

    triggerEffect(scene.effect);
    renderSpeaker(scene.speaker);
    renderImage(scene.image);
    playVoice(scene.audio);

    // Новый кадр — прокрутка нижнего блока снова с самого верха
    if (ui.scroll) ui.scroll.scrollTop = 0;

    // Очистка контейнера кнопок
    ui.choices.classList.remove('is-leaving');
    ui.choices.innerHTML = '';

    // Баблы или финал появляются, когда текст допечатался
    revealText(scene.text, () => {
        if (token !== sceneToken) return;

        if (scene.isEnding) {
            renderEndingUI();
        } else {
            renderChoices(scene);
        }
    });
}

// ======================================================================
// 6. ОТРИСОВКА ФИНАЛА (иконки соцсетей + кнопки)
// ======================================================================
function renderEndingUI() {
    const socialBlock = document.createElement('div');
    socialBlock.className = 'social-block';

    const socialTitle = document.createElement('div');
    socialTitle.className = 'social-title';
    socialTitle.innerText = 'Ищи её здесь:';
    socialBlock.appendChild(socialTitle);

    const socialIcons = document.createElement('div');
    socialIcons.className = 'social-icons';

    const links = [
        { name: 'YouTube', url: 'https://www.youtube.com/@Пуська-килла?sub_confirmation=1', icon: 'images/youtube.webp' },
        { name: 'Telegram', url: 'https://t.me/CAZOROK_BATAKY', icon: 'images/telegram.webp' },
        { name: 'TikTok', url: 'https://www.tiktok.com/@killa_chan228', icon: 'images/tiktok.webp' }
    ];

    links.forEach((link, i) => {
        const a = document.createElement('a');
        a.href = link.url;
        a.target = '_blank';
        a.title = link.name;
        a.className = 'social-link';
        a.style.setProperty('--i', i + 1); // иконки выскакивают по очереди

        const img = document.createElement('img');
        img.src = link.icon;
        img.alt = link.name;
        img.className = 'social-icon-img';

        a.appendChild(img);
        socialIcons.appendChild(a);
    });

    socialBlock.appendChild(socialIcons);
    ui.choices.appendChild(socialBlock);

    // Кнопка "Начать заново" (без иконки, текст строго по центру)
    const restartBtn = document.createElement('button');
    restartBtn.className = 'btn bubble';
    restartBtn.style.setProperty('--i', 3);
    restartBtn.innerHTML = `<span class="btn-text" style="margin-right: 0;">Начать заново</span>`;
    restartBtn.addEventListener('click', () => {
        if (ui.bgm) ui.bgm.play().catch(() => {});
        chooseOption(restartBtn, 'start');
    });
    ui.choices.appendChild(restartBtn);

    // Кнопка "Пойти нахер" (текст строго по центру, фак сразу справа от текста)
    const fuckOffBtn = document.createElement('button');
    fuckOffBtn.className = 'btn btn-danger btn-fuck bubble';
    fuckOffBtn.style.setProperty('--i', 4);
    fuckOffBtn.innerHTML = `<span class="btn-text">Пойти нахер</span><span class="btn-icon-right">🖕</span>`;
    fuckOffBtn.addEventListener('click', () => {
        window.location.href = 'https://google.com/search?q=пішов+нахуй';
    });
    ui.choices.appendChild(fuckOffBtn);
}

// ======================================================================
// 7. ИНИЦИАЛИЗАЦИЯ И ЗАГРУЗКА JSON
// ======================================================================
async function initGame() {
    setupEffectLayer();

    // Тап по экрану, пока печатается текст, — показать реплику целиком
    if (ui.container) {
        ui.container.addEventListener('pointerdown', () => {
            if (revealFinish) {
                inputLockUntil = performance.now() + 300; // чтобы тап не попал по вылетевшему баблу
                revealFinish();
            }
        });
    }

    try {
        const response = await fetch('data/story.json');

        if (!response.ok) {
            throw new Error(`Ошибка загрузки: ${response.status} ${response.statusText}`);
        }

        storyData = await response.json();

        initBGM();
    } catch (error) {
        console.error('Ошибка инициализации игры:', error);
        if (ui.startOverlay) ui.startOverlay.classList.add('hidden');
        ui.text.innerText = 'Не удалось загрузить данные игры. Убедитесь, что запустили через локальный сервер (Live Server).';
    }
}

document.addEventListener('DOMContentLoaded', () => {
    initGame();
});