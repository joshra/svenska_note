(() => {
  const STORAGE_KEY = "svNotebookProgressV1";

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  const data = (window.SV_NOTEBOOK_DATA && window.SV_NOTEBOOK_DATA.items) || [];
  const tags = Array.from(new Set(data.flatMap((x) => x.tags || []))).sort((a, b) => a.localeCompare(b, "zh-Hant"));

  const state = {
    route: "cards",
    tag: "全部",
    promptSide: "sv",
    audio: "on",
    cards: {
      idx: 0,
      flipped: false,
      deck: [],
    },
    quiz: {
      current: null,
      selected: null,
      reveal: false,
      score: 0,
      total: 0,
    },
    cloze: {
      current: null,
      input: "",
      reveal: false,
      ok: null,
    },
    enett: {
      deck: [],
      idx: 0,
      current: null,
      selected: null,
      reveal: false,
      score: 0,
      total: 0,
      wrongIds: [],
      mode: "all", // all | wrong
      showHint: true,
    },
    stats: loadStats(),
  };

  function loadStats() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { known: {}, wrong: {}, events: [] };
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return { known: {}, wrong: {}, events: [] };
      return {
        known: parsed.known || {},
        wrong: parsed.wrong || {},
        events: parsed.events || [],
      };
    } catch {
      return { known: {}, wrong: {}, events: [] };
    }
  }

  function saveStats() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.stats));
  }

  function nowISO() {
    return new Date().toISOString();
  }

  function normalize(s) {
    return (s || "").toString().trim().toLowerCase();
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function poolByTag(tag) {
    if (!tag || tag === "全部") return data;
    return data.filter((x) => (x.tags || []).includes(tag));
  }

  function ensureDeck() {
    const pool = poolByTag(state.tag).filter((x) => x.type !== "grammar");
    state.cards.deck = shuffle(pool);
    state.cards.idx = 0;
    state.cards.flipped = false;
  }

  function currentCard() {
    if (!state.cards.deck.length) ensureDeck();
    return state.cards.deck[state.cards.idx % state.cards.deck.length] || null;
  }

  function speakSwedish(text) {
    if (state.audio !== "on") return;
    const t = (text || "").trim();
    if (!t) return;
    if (!("speechSynthesis" in window)) return;

    const utter = new SpeechSynthesisUtterance(t);
    utter.lang = "sv-SE";
    const voices = speechSynthesis.getVoices ? speechSynthesis.getVoices() : [];
    const v = voices.find((x) => (x.lang || "").toLowerCase().startsWith("sv")) || null;
    if (v) utter.voice = v;
    speechSynthesis.cancel();
    speechSynthesis.speak(utter);
  }

  function initControls() {
    const tagSel = $("#filter-tag");
    tagSel.innerHTML = "";
    const all = document.createElement("option");
    all.value = "全部";
    all.textContent = "全部";
    tagSel.appendChild(all);
    tags.forEach((t) => {
      const opt = document.createElement("option");
      opt.value = t;
      opt.textContent = t;
      tagSel.appendChild(opt);
    });

    tagSel.value = state.tag;
    tagSel.addEventListener("change", () => {
      state.tag = tagSel.value;
      ensureDeck();
      resetQuiz();
      resetCloze();
      render();
    });

    const promptSel = $("#prompt-side");
    promptSel.value = state.promptSide;
    promptSel.addEventListener("change", () => {
      state.promptSide = promptSel.value;
      state.cards.flipped = false;
      render();
    });

    const audioSel = $("#audio-toggle");
    audioSel.value = state.audio;
    audioSel.addEventListener("change", () => {
      state.audio = audioSel.value;
      render();
    });
  }

  function initNav() {
    $$(".tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.route = btn.dataset.route || "cards";
        $$(".tab").forEach((x) => x.setAttribute("aria-current", x === btn ? "page" : "false"));
        render();
      });
    });
  }

  function inc(map, key) {
    map[key] = (map[key] || 0) + 1;
  }

  function recordEvent(kind, payload) {
    state.stats.events.push({ t: nowISO(), kind, payload });
    if (state.stats.events.length > 500) state.stats.events = state.stats.events.slice(-500);
    saveStats();
  }

  function markKnown(item, isKnown) {
    if (!item) return;
    if (isKnown) inc(state.stats.known, item.id);
    else inc(state.stats.wrong, item.id);
    recordEvent(isKnown ? "known" : "wrong", { id: item.id, type: item.type, tag: state.tag });
  }

  function render() {
    const panel = $("#panel-content");
    panel.innerHTML = "";
    if (state.route === "cards") panel.appendChild(renderCards());
    else if (state.route === "quiz") panel.appendChild(renderQuiz());
    else if (state.route === "cloze") panel.appendChild(renderCloze());
    else if (state.route === "enett") panel.appendChild(renderEnEtt());
    else panel.appendChild(renderStats());
  }

  // ---- Cards ----
  function renderCards() {
    const wrap = document.createElement("div");
    wrap.className = "card";

    const item = currentCard();
    if (!item) {
      wrap.textContent = "目前沒有可練習的項目。";
      return wrap;
    }

    const front = document.createElement("div");
    front.className = "card__front";
    const back = document.createElement("div");
    back.className = "card__back";

    const frontText = state.promptSide === "sv" ? item.sv : (item.zh || item.en || item.sv);
    const backText = state.promptSide === "sv" ? (item.zh || item.en || "（無翻譯）") : item.sv;

    front.textContent = frontText;
    back.textContent = state.cards.flipped ? backText : "（點「翻面」或按空白鍵）";

    const meta = document.createElement("div");
    meta.className = "card__meta";
    const tagText = (item.tags || []).join(" / ") || "未分類";
    meta.textContent = `${item.type}｜${tagText}｜${state.cards.idx + 1}/${state.cards.deck.length}`;

    const row = document.createElement("div");
    row.className = "row";
    row.style.marginTop = "14px";

    const btnFlip = button("翻面", "btn primary", () => {
      state.cards.flipped = !state.cards.flipped;
      if (state.cards.flipped) speakSwedish(item.sv);
      render();
    });
    const btnPrev = button("上一張", "btn", () => {
      state.cards.idx = (state.cards.idx - 1 + state.cards.deck.length) % state.cards.deck.length;
      state.cards.flipped = false;
      render();
    });
    const btnNext = button("下一張", "btn", () => {
      state.cards.idx = (state.cards.idx + 1) % state.cards.deck.length;
      state.cards.flipped = false;
      render();
    });
    const btnKnow = button("我會（+1）", "btn ok", () => {
      markKnown(item, true);
      state.cards.idx = (state.cards.idx + 1) % state.cards.deck.length;
      state.cards.flipped = false;
      render();
    });
    const btnDont = button("不熟（+1）", "btn bad", () => {
      markKnown(item, false);
      state.cards.idx = (state.cards.idx + 1) % state.cards.deck.length;
      state.cards.flipped = false;
      render();
    });
    const btnSpeak = button("朗讀瑞典語", "btn", () => speakSwedish(item.sv));

    row.append(btnPrev, btnFlip, btnNext, btnKnow, btnDont, btnSpeak);

    wrap.append(front, back, meta, row);
    return wrap;
  }

  function onKeydown(e) {
    if (state.route === "cards") {
      if (e.code === "Space") {
        e.preventDefault();
        const item = currentCard();
        state.cards.flipped = !state.cards.flipped;
        if (state.cards.flipped && item) speakSwedish(item.sv);
        render();
      }
      if (e.code === "ArrowRight") {
        e.preventDefault();
        state.cards.idx = (state.cards.idx + 1) % Math.max(1, state.cards.deck.length);
        state.cards.flipped = false;
        render();
      }
      if (e.code === "ArrowLeft") {
        e.preventDefault();
        state.cards.idx = (state.cards.idx - 1 + Math.max(1, state.cards.deck.length)) % Math.max(1, state.cards.deck.length);
        state.cards.flipped = false;
        render();
      }
      return;
    }

    if (state.route === "enett") {
      if (e.key === "1") {
        e.preventDefault();
        answerEnEtt("en");
        render();
      }
      if (e.key === "2") {
        e.preventDefault();
        answerEnEtt("ett");
        render();
      }
      if (e.code === "Enter" || e.code === "Space" || e.code === "ArrowRight") {
        e.preventDefault();
        nextEnEtt();
        render();
      }
      return;
    }
  }

  // ---- Quiz ----
  function resetQuiz() {
    state.quiz = { current: null, selected: null, reveal: false, score: 0, total: 0 };
  }

  function pickQuizQuestion() {
    const pool = poolByTag(state.tag).filter((x) => ["vocab", "phrase", "sentence"].includes(x.type));
    if (pool.length < 4) return null;

    const q = pool[Math.floor(Math.random() * pool.length)];
    const askSv = state.promptSide === "sv";
    const prompt = askSv ? q.sv : (q.zh || q.en || q.sv);
    const correct = askSv ? (q.zh || q.en || q.sv) : q.sv;

    const distractors = shuffle(pool.filter((x) => x.id !== q.id)).slice(0, 3).map((x) => (askSv ? (x.zh || x.en || x.sv) : x.sv));
    const options = shuffle([correct, ...distractors]);
    const answerIdx = options.indexOf(correct);
    return { item: q, askSv, prompt, options, answerIdx };
  }

  function ensureQuiz() {
    if (state.quiz.current) return;
    state.quiz.current = pickQuizQuestion();
    state.quiz.selected = null;
    state.quiz.reveal = false;
  }

  function renderQuiz() {
    ensureQuiz();
    const q = state.quiz.current;
    const wrap = document.createElement("div");
    wrap.className = "card";
    if (!q) {
      wrap.textContent = "題庫不足（至少需要 4 個可選項）。請切換到「全部」或新增更多詞彙。";
      return wrap;
    }

    const title = document.createElement("div");
    title.className = "card__front";
    title.style.fontSize = "22px";
    title.textContent = `請選出正確答案：${q.prompt}`;

    const choices = document.createElement("div");
    choices.style.marginTop = "12px";
    choices.style.display = "grid";
    choices.style.gap = "10px";

    q.options.forEach((opt, idx) => {
      const row = document.createElement("div");
      row.className = "choice";
      if (state.quiz.reveal) {
        if (idx === q.answerIdx) row.classList.add("correct");
        else if (idx === state.quiz.selected) row.classList.add("wrong");
      }
      const left = document.createElement("div");
      left.textContent = opt;
      const right = document.createElement("div");
      right.className = "choice__right";
      right.textContent = state.quiz.reveal && idx === q.answerIdx ? "正解" : "";
      row.append(left, right);

      row.addEventListener("click", () => {
        if (state.quiz.reveal) return;
        state.quiz.selected = idx;
        state.quiz.reveal = true;
        state.quiz.total += 1;
        const ok = idx === q.answerIdx;
        if (ok) state.quiz.score += 1;
        markKnown(q.item, ok);
        speakSwedish(q.item.sv);
        render();
      });
      choices.appendChild(row);
    });

    const footer = document.createElement("div");
    footer.className = "row";
    footer.style.marginTop = "14px";

    const btnNext = button("下一題", "btn primary", () => {
      state.quiz.current = pickQuizQuestion();
      state.quiz.selected = null;
      state.quiz.reveal = false;
      render();
    });
    const btnReset = button("重置分數", "btn", () => {
      resetQuiz();
      render();
    });
    const score = document.createElement("div");
    score.className = "muted";
    score.style.marginTop = "0";
    score.textContent = `分數：${state.quiz.score}/${state.quiz.total}`;

    footer.append(btnNext, btnReset, score);
    wrap.append(title, choices, footer);
    return wrap;
  }

  // ---- Cloze ----
  function resetCloze() {
    state.cloze = { current: null, input: "", reveal: false, ok: null };
  }

  function pickCloze() {
    const pool = poolByTag(state.tag).filter((x) => x.type === "cloze" && x.answer && x.sv && x.sv.includes("____"));
    if (!pool.length) return null;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function ensureCloze() {
    if (state.cloze.current) return;
    state.cloze.current = pickCloze();
    state.cloze.input = "";
    state.cloze.reveal = false;
    state.cloze.ok = null;
  }

  function renderCloze() {
    ensureCloze();
    const item = state.cloze.current;
    const wrap = document.createElement("div");
    wrap.className = "card";
    if (!item) {
      wrap.textContent = "目前沒有填空題（可切換標籤到「全部」）。";
      return wrap;
    }

    const front = document.createElement("div");
    front.className = "card__front";
    front.style.fontSize = "22px";
    front.textContent = item.sv;

    const hint = document.createElement("div");
    hint.className = "card__back";
    hint.textContent = item.zh ? `提示：${item.zh}` : "提示：請填入正確的瑞典語單字";

    const input = document.createElement("input");
    input.className = "input";
    input.placeholder = "輸入答案（例如：också）";
    input.value = state.cloze.input;
    input.addEventListener("input", () => {
      state.cloze.input = input.value;
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        checkCloze();
      }
    });

    const result = document.createElement("div");
    result.className = "muted";
    if (state.cloze.ok === true) result.innerHTML = `結果：<span style="color: var(--ok)">正確</span>`;
    else if (state.cloze.ok === false) result.innerHTML = `結果：<span style="color: var(--danger)">不對</span>（正解：<code>${item.answer}</code>）`;
    else result.textContent = "按 Enter 或點「檢查」判定。";

    const row = document.createElement("div");
    row.className = "row";
    row.style.marginTop = "12px";
    row.append(
      button("檢查", "btn primary", checkCloze),
      button("顯示答案", "btn", () => {
        state.cloze.reveal = true;
        state.cloze.ok = false;
        render();
      }),
      button("下一題", "btn", () => {
        state.cloze.current = pickCloze();
        state.cloze.input = "";
        state.cloze.reveal = false;
        state.cloze.ok = null;
        render();
      }),
      button("朗讀句子", "btn", () => speakSwedish(item.sv.replace("____", item.answer)))
    );

    if (state.cloze.reveal) {
      const a = document.createElement("div");
      a.className = "card__back";
      a.style.marginTop = "10px";
      a.innerHTML = `答案：<code>${item.answer}</code>`;
      wrap.append(front, hint, input, row, result, a);
      return wrap;
    }

    wrap.append(front, hint, input, row, result);
    return wrap;
  }

  function checkCloze() {
    const item = state.cloze.current;
    if (!item) return;
    const ok = normalize(state.cloze.input) === normalize(item.answer);
    state.cloze.ok = ok;
    markKnown(item, ok);
    speakSwedish(item.sv.replace("____", item.answer));
    render();
  }

  // ---- En/Ett ----
  function resetEnEtt() {
    state.enett = {
      deck: [],
      idx: 0,
      current: null,
      selected: null,
      reveal: false,
      score: 0,
      total: 0,
      wrongIds: [],
      mode: state.enett.mode || "all",
      showHint: state.enett.showHint ?? true,
    };
  }

  function parseArticleSv(sv) {
    const t = (sv || "").trim();
    const m = t.match(/^(en|ett)\s+(.+)$/i);
    if (!m) return { article: null, noun: t };
    return { article: m[1].toLowerCase(), noun: m[2].trim() };
  }

  function enEttPoolAll() {
    return data.filter((x) => x.type === "vocab" && (x.tags || []).includes("en/ett"));
  }

  function ensureEnEttDeck() {
    const pool = enEttPoolAll();
    const wrongSet = new Set(state.enett.wrongIds || []);
    const usePool = state.enett.mode === "wrong" ? pool.filter((x) => wrongSet.has(x.id)) : pool;
    state.enett.deck = shuffle(usePool);
    state.enett.idx = 0;
    state.enett.current = null;
    state.enett.selected = null;
    state.enett.reveal = false;
  }

  function pickEnEttQuestion() {
    const deck = state.enett.deck.length ? state.enett.deck : enEttPoolAll();
    if (!deck.length) return null;
    const item = deck[state.enett.idx % deck.length];
    const parsed = parseArticleSv(item.sv);
    if (!parsed.article) return null;
    return {
      item,
      noun: parsed.noun,
      article: parsed.article, // en | ett
      zh: item.zh || item.en || "",
    };
  }

  function ensureEnEtt() {
    if (!state.enett.deck.length) ensureEnEttDeck();
    if (!state.enett.current) state.enett.current = pickEnEttQuestion();
  }

  function answerEnEtt(choice) {
    if (!state.enett.current || state.enett.reveal) return;
    state.enett.selected = choice;
    state.enett.reveal = true;
    state.enett.total += 1;
    const ok = choice === state.enett.current.article;
    if (ok) state.enett.score += 1;
    markKnown(state.enett.current.item, ok);
    if (!ok) {
      const set = new Set(state.enett.wrongIds);
      set.add(state.enett.current.item.id);
      state.enett.wrongIds = Array.from(set);
    }
  }

  function nextEnEtt() {
    state.enett.idx += 1;
    state.enett.current = pickEnEttQuestion();
    state.enett.selected = null;
    state.enett.reveal = false;
  }

  function renderEnEtt() {
    ensureEnEtt();
    const wrap = document.createElement("div");
    wrap.className = "card";

    const pool = enEttPoolAll();
    const q = state.enett.current;
    if (!pool.length) {
      wrap.textContent = "目前沒有 en/ett 題庫。";
      return wrap;
    }
    if (!q) {
      wrap.textContent = "題庫格式不正確（需要像「en bil / ett hus」）。";
      return wrap;
    }

    const title = document.createElement("div");
    title.className = "card__front";
    title.style.fontSize = "22px";
    title.textContent = `請選冠詞：___ ${q.noun}`;

    const hint = document.createElement("div");
    hint.className = "card__back";
    hint.textContent = state.enett.showHint && q.zh ? `提示：${q.zh}` : "提示：可在下方切換顯示/隱藏中文";

    const choices = document.createElement("div");
    choices.style.marginTop = "12px";
    choices.style.display = "grid";
    choices.style.gridTemplateColumns = "1fr 1fr";
    choices.style.gap = "10px";

    ["en", "ett"].forEach((art) => {
      const row = document.createElement("div");
      row.className = "choice";
      if (state.enett.reveal) {
        if (art === q.article) row.classList.add("correct");
        else if (art === state.enett.selected) row.classList.add("wrong");
      }
      const left = document.createElement("div");
      left.textContent = art;
      const right = document.createElement("div");
      right.className = "choice__right";
      right.textContent = state.enett.reveal && art === q.article ? "正解" : "";
      row.append(left, right);
      row.addEventListener("click", () => {
        answerEnEtt(art);
        render();
      });
      choices.appendChild(row);
    });

    const meta = document.createElement("div");
    meta.className = "muted";
    const deckN = state.enett.deck.length || pool.length;
    const modeLabel = state.enett.mode === "wrong" ? "錯題重練" : "全部題庫";
    meta.innerHTML = `模式：<code>${modeLabel}</code>｜題庫：<code>${deckN}</code>｜進度：<code>${(state.enett.idx % deckN) + 1}/${deckN}</code>｜分數：<code>${state.enett.score}/${state.enett.total}</code>｜錯題數：<code>${state.enett.wrongIds.length}</code>`;

    const row = document.createElement("div");
    row.className = "row";
    row.style.marginTop = "14px";
    row.append(
      button("下一題", "btn primary", () => {
        nextEnEtt();
        render();
      }),
      button("快捷鍵：1=en / 2=ett / Enter=下一題", "btn", () => {}),
      button(state.enett.showHint ? "隱藏中文" : "顯示中文", "btn", () => {
        state.enett.showHint = !state.enett.showHint;
        render();
      }),
      button("改成全部題庫", "btn", () => {
        state.enett.mode = "all";
        ensureEnEttDeck();
        state.enett.current = pickEnEttQuestion();
        render();
      }),
      button("改成錯題重練", "btn", () => {
        state.enett.mode = "wrong";
        ensureEnEttDeck();
        state.enett.current = pickEnEttQuestion();
        render();
      }),
      button("重置分數", "btn", () => {
        const { mode, showHint, wrongIds } = state.enett;
        resetEnEtt();
        state.enett.mode = mode;
        state.enett.showHint = showHint;
        state.enett.wrongIds = wrongIds;
        ensureEnEttDeck();
        state.enett.current = pickEnEttQuestion();
        render();
      }),
      button("清空錯題", "btn bad", () => {
        state.enett.wrongIds = [];
        if (state.enett.mode === "wrong") {
          state.enett.mode = "all";
          ensureEnEttDeck();
          state.enett.current = pickEnEttQuestion();
        }
        render();
      })
    );

    if (state.enett.reveal) {
      const reveal = document.createElement("div");
      reveal.className = "card__back";
      reveal.style.marginTop = "10px";
      reveal.innerHTML = `答案：<code>${q.article} ${q.noun}</code>`;
      wrap.append(title, hint, choices, meta, row, reveal);
      return wrap;
    }

    wrap.append(title, hint, choices, meta, row);
    return wrap;
  }

  // ---- Stats ----
  function renderStats() {
    const wrap = document.createElement("div");
    wrap.className = "card";

    const pool = poolByTag(state.tag);
    const practiced = Object.keys(state.stats.known).length + Object.keys(state.stats.wrong).length;
    const events = state.stats.events.length;
    const knownCount = Object.values(state.stats.known).reduce((a, b) => a + b, 0);
    const wrongCount = Object.values(state.stats.wrong).reduce((a, b) => a + b, 0);
    const acc = knownCount + wrongCount > 0 ? Math.round((knownCount / (knownCount + wrongCount)) * 100) : 0;

    const title = document.createElement("div");
    title.className = "card__front";
    title.style.fontSize = "22px";
    title.textContent = "你的練習進度（本機儲存）";

    const kpis = document.createElement("div");
    kpis.className = "grid2";
    kpis.style.marginTop = "12px";
    kpis.append(
      kpi(`${knownCount}`, "標記「我會」總次數"),
      kpi(`${wrongCount}`, "標記「不熟/錯誤」總次數"),
      kpi(`${acc}%`, "整體正確率（粗估）"),
      kpi(`${events}`, "紀錄事件數（近 500）")
    );

    const info = document.createElement("div");
    info.className = "muted";
    info.innerHTML = `目前標籤：<code>${state.tag}</code>｜此標籤項目數：<code>${pool.length}</code>｜有紀錄的項目數（粗估）：<code>${practiced}</code>`;

    const row = document.createElement("div");
    row.className = "row";
    row.style.marginTop = "12px";
    row.append(
      button("清除所有進度", "btn bad", () => {
        if (!confirm("確定要清除所有進度？（此操作無法復原）")) return;
        localStorage.removeItem(STORAGE_KEY);
        state.stats = loadStats();
        render();
      }),
      button("匯出進度 JSON", "btn", () => {
        const blob = new Blob([JSON.stringify(state.stats, null, 2)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "sv-notebook-progress.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      })
    );

    wrap.append(title, kpis, info, row);
    return wrap;
  }

  function kpi(value, label) {
    const el = document.createElement("div");
    el.className = "kpi";
    const v = document.createElement("div");
    v.className = "kpi__value";
    v.textContent = value;
    const l = document.createElement("div");
    l.className = "kpi__label";
    l.textContent = label;
    el.append(v, l);
    return el;
  }

  function button(text, cls, onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = cls;
    b.textContent = text;
    if (!onClick) {
      b.disabled = true;
      b.style.opacity = "0.7";
      b.style.cursor = "default";
    }
    b.addEventListener("click", onClick);
    return b;
  }

  // ---- Boot ----
  function boot() {
    initControls();
    initNav();
    ensureDeck();
    ensureQuiz();
    ensureCloze();
    ensureEnEtt();
    render();
    window.addEventListener("keydown", onKeydown);

    // 有些瀏覽器需要先觸發一次 voices 取得，這裡預熱一下（不保證一定有 sv 聲音）。
    if ("speechSynthesis" in window && speechSynthesis.getVoices) speechSynthesis.getVoices();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();

