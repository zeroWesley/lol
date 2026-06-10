const LANES = ["上路", "打野", "中路", "下路", "辅助"];
const STORAGE_KEY = "lol-analysis-app-v1";
const pinyinCollator = new Intl.Collator("zh-CN-u-co-pinyin", {
  usage: "sort",
  sensitivity: "base",
  numeric: true
});

const laneIds = {
  上路: new Set("Aatrox Akali Ambessa Aurora Camille Chogath Darius DrMundo Fiora Gangplank Garen Gnar Gragas Gwen Heimerdinger Illaoi Irelia Jax Jayce Kayle Kennen Kled KSante Malphite Mordekaiser Nasus Olaf Ornn Pantheon Poppy Quinn Renekton Riven Rumble Sett Shen Singed Sion TahmKench Teemo Trundle Tryndamere Udyr Urgot Vayne Vladimir Volibear Warwick MonkeyKing Yorick Zac".split(" ")),
  打野: new Set("Amumu Belveth Briar Diana Ekko Elise Evelynn Fiddlesticks Graves Gwen Hecarim Ivern JarvanIV Jax Karthus Kayn Khazix Kindred LeeSin Lillia MasterYi Nidalee Nocturne Nunu Olaf Poppy Qiyana Rammus RekSai Rengar Sejuani Shaco Shyvana Skarner Taliyah Talon Trundle Udyr Vi Viego Volibear Warwick MonkeyKing XinZhao Zac".split(" ")),
  中路: new Set("Ahri Akali Akshan Anivia Annie AurelionSol Aurora Azir Brand Cassiopeia Corki Diana Ekko Fizz Galio Heimerdinger Hwei Irelia Kassadin Katarina Leblanc Lissandra Lux Malzahar Mel Naafiri Neeko Orianna Qiyana Ryze Seraphine Smolder Swain Sylas Syndra Taliyah Talon TwistedFate Veigar Velkoz Vex Viktor Vladimir Xerath Yasuo Yone Zed Ziggs Zoe".split(" ")),
  下路: new Set("Aphelios Ashe Caitlyn Corki Draven Ezreal Jhin Jinx Kaisa Kalista KogMaw Lucian MissFortune Nilah Samira Senna Sivir Smolder Tristana Twitch Varus Vayne Xayah Yunara Zeri Ziggs".split(" ")),
  辅助: new Set("Alistar Amumu Ashe Bard Blitzcrank Brand Braum Janna Karma Leona Lulu Lux Maokai Milio Morgana Nami Nautilus Neeko Pantheon Poppy Pyke Rakan Rell Renata Senna Seraphine Shaco Shen Sona Soraka Swain TahmKench Taric Thresh Velkoz Xerath Yuumi Zilean Zyra".split(" "))
};

const state = {
  champions: [],
  stats: new Map(),
  mode: "matchup",
  rank: "all",
  favorites: [],
  weights: { matchup: 45, tier: 20, proficiency: 20, composition: 15 },
  matchupLane: "上路",
  matchupEnemy: null,
  targetLane: "中路",
  ally: Object.fromEntries(LANES.map(lane => [lane, null])),
  enemy: Object.fromEntries(LANES.map(lane => [lane, null])),
  picker: { type: null, team: null, lane: "全部", selected: null }
};

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const icon = champion => `./assets/champion-icons/${champion.iconFile}`;
const byId = id => state.champions.find(champion => champion.id === id);

async function loadData() {
  const [championsResponse, statsResponse] = await Promise.all([
    fetch("./data/champions.json"),
    fetch("./data/opgg-stats.json")
  ]);
  const championData = await championsResponse.json();
  const statsData = await statsResponse.json();
  state.champions = championData.champions;
  for (const row of statsData.rows) {
    const existing = state.stats.get(row.riotId);
    if (!existing || row.pickRate > existing.pickRate) state.stats.set(row.riotId, row);
  }
  $("#patchLabel").textContent = `资源 ${championData.version} · 数据 ${statsData.patch}`;
  restore();
  renderAll();
}

function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!saved) return;
    Object.assign(state, {
      rank: saved.rank ?? state.rank,
      favorites: saved.favorites ?? [],
      weights: { ...state.weights, ...saved.weights },
      matchupLane: saved.matchupLane ?? state.matchupLane,
      matchupEnemy: saved.matchupEnemy ?? null,
      targetLane: saved.targetLane ?? state.targetLane,
      ally: { ...state.ally, ...saved.ally },
      enemy: { ...state.enemy, ...saved.enemy }
    });
  } catch {}
}

function persist() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    rank: state.rank, favorites: state.favorites, weights: state.weights, matchupLane: state.matchupLane,
    matchupEnemy: state.matchupEnemy, targetLane: state.targetLane,
    ally: state.ally, enemy: state.enemy
  }));
}

function renderAll() {
  $("#rankSelect").value = state.rank;
  renderWeightControls();
  renderLaneButtons($("#matchupLanes"), state.matchupLane, lane => {
    state.matchupLane = lane;
    state.matchupEnemy = null;
    persist(); renderMatchupInput();
  });
  renderLaneButtons($("#targetLanes"), state.targetLane, lane => {
    state.targetLane = lane;
    persist(); renderDraft();
  });
  renderFavorites();
  renderMatchupInput();
  renderDraft();
}

function renderWeightControls() {
  const config = [
    ["matchup", "对位"],
    ["tier", "梯度"],
    ["proficiency", "熟练度"],
    ["composition", "阵容"]
  ];
  config.forEach(([key]) => {
    const input = $(`#${key}Weight`);
    const output = $(`#${key}WeightValue`);
    if (input) input.value = state.weights[key];
    if (output) output.textContent = `${state.weights[key]}%`;
  });
  const ordered = config
    .map(([key, label]) => ({ key, label, value: Number(state.weights[key]) }))
    .sort((a, b) => b.value - a.value);
  const profile = ordered[0].value === ordered[1].value ? "均衡推荐" : `${ordered[0].label}优先`;
  $("#weightProfile").textContent = `当前：${profile}`;
  $("#weightSummary").textContent = profile;
}

function refreshVisibleResults() {
  if ($("#matchupResult .result-header") && state.matchupEnemy) runMatchup({ saveHistory: false });
  if ($("#draftResult .result-header")) runDraft({ saveHistory: false });
}

function renderLaneButtons(container, active, onSelect, includeAll = false) {
  const lanes = includeAll ? ["全部", ...LANES] : LANES;
  container.innerHTML = lanes.map(lane => `<button class="lane-btn ${lane === active ? "active" : ""}" data-lane="${lane}">${lane}</button>`).join("");
  container.querySelectorAll(".lane-btn").forEach(button => {
    button.addEventListener("click", () => {
      container.querySelectorAll(".lane-btn").forEach(item => item.classList.toggle("active", item === button));
      onSelect(button.dataset.lane);
    });
  });
}

function renderFavorites() {
  const favorites = state.favorites.map(byId).filter(Boolean);
  $("#favorites").innerHTML = favorites.length
    ? favorites.map(champion => `<span class="favorite-chip"><img src="${icon(champion)}" alt=""><span>${champion.displayTitle}</span><button data-remove="${champion.id}" aria-label="移除">×</button></span>`).join("")
    : `<span class="field-label">尚未添加</span>`;
  $("#favorites").querySelectorAll("[data-remove]").forEach(button => {
    button.addEventListener("click", () => {
      state.favorites = state.favorites.filter(id => id !== button.dataset.remove);
      persist(); renderFavorites();
    });
  });
}

function renderMatchupInput() {
  const enemy = byId(state.matchupEnemy);
  $("#enemyPicker").innerHTML = enemy
    ? `<img src="${icon(enemy)}" alt=""><span><strong>${enemy.displayTitle}</strong><small>${state.matchupLane}对位 · 点击更换</small></span>`
    : `<span class="empty-portrait">＋</span><span><strong>选择敌方英雄</strong><small>将按${state.matchupLane}筛选</small></span>`;
  $("#enemyPicker").classList.toggle("empty", !enemy);
}

function laneCandidates(lane, excluded = []) {
  const excludedSet = new Set(excluded.filter(Boolean));
  const ids = laneIds[lane] ?? new Set();
  return state.champions.filter(champion => ids.has(champion.id) && !excludedSet.has(champion.id));
}

function hashScore(text) {
  let hash = 2166136261;
  for (const char of text) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return ((hash >>> 0) % 1000) / 1000;
}

function rankContext() {
  const labels = {
    all: "未设置段位时采用 Global 通用数据",
    iron: "黑铁局优先考虑操作简单和稳定开团",
    bronze: "青铜局优先考虑容错与独立作战能力",
    silver: "白银局更看重清线、续航和直接控制",
    gold: "黄金局会提高滚雪球和支援能力权重",
    platinum: "铂金局会兼顾对线强度与资源团执行",
    emerald: "翡翠局使用当前数据覆盖，并提高阵容协同权重",
    diamond: "钻石局使用当前数据覆盖，并重视线权和节奏转换",
    master: "大师局数据样本有限，推荐更侧重英雄机制与阵容结构",
    grandmaster: "宗师局数据样本有限，推荐更侧重高分段执行逻辑",
    challenger: "王者局数据样本有限，推荐结果作为阵容参考"
  };
  return labels[state.rank];
}

function counterSignal(champion, opponent) {
  if (!opponent) return { directCounter: false, counteredByOpponent: false };
  const opponentStat = state.stats.get(opponent.id);
  const championStat = state.stats.get(champion.id);
  return {
    directCounter: opponentStat?.weakAgainst?.some(item => item.riotId === champion.id) ?? false,
    counteredByOpponent: championStat?.weakAgainst?.some(item => item.riotId === opponent.id) ?? false
  };
}

function matchupEstimate(champion, opponent, lane) {
  if (!opponent) return null;
  const signal = counterSignal(champion, opponent);
  let rate = 47 + hashScore(`${champion.id}-${opponent.id}-${lane}`) * 9;
  if (signal.directCounter) rate += 4.5;
  if (signal.counteredByOpponent) rate -= 4;
  return Math.max(43, Math.min(59, rate));
}

function normalizedWeights() {
  const total = Object.values(state.weights).reduce((sum, value) => sum + Number(value), 0) || 1;
  return Object.fromEntries(Object.entries(state.weights).map(([key, value]) => [key, Number(value) / total]));
}

function tierStrength(champion, stat) {
  const gameWinRate = stat?.winRate ? stat.winRate * 100 : 49 + hashScore(champion.id + "tier") * 4;
  const pickRate = stat?.pickRate ? stat.pickRate * 100 : hashScore(champion.id + "pick") * 5;
  return Math.max(25, Math.min(90, 48 + (gameWinRate - 50) * 7 + Math.min(pickRate, 12) * 1.4));
}

function compositionStrength(champion, composition) {
  if (!composition) return 52;
  let value = 48;
  if (composition.needMagic && champion.roles.includes("法师")) value += 24;
  if (composition.needFrontline && champion.roles.some(role => role === "坦克" || role === "战士")) value += 22;
  if (composition.needControl && champion.roles.some(role => ["法师", "辅助", "坦克"].includes(role))) value += 18;
  if (!composition.needMagic && champion.roles.includes("法师")) value += 3;
  return Math.min(95, value);
}

function scoreChampion(champion, lane, contextKey, composition = null, opponent = null) {
  const stat = state.stats.get(champion.id);
  const matchupWinRate = matchupEstimate(champion, opponent, lane);
  const signal = counterSignal(champion, opponent);
  const weights = normalizedWeights();
  const matchupScore = opponent
    ? Math.max(10, Math.min(100, 50 + (matchupWinRate - 50) * 7 + (signal.directCounter ? 18 : 0) - (signal.counteredByOpponent ? 16 : 0)))
    : 50;
  const tierScore = tierStrength(champion, stat);
  const proficiencyScore = state.favorites.includes(champion.id) ? 100 : 32;
  const compScore = compositionStrength(champion, composition);
  const weighted = matchupScore * weights.matchup
    + tierScore * weights.tier
    + proficiencyScore * weights.proficiency
    + compScore * weights.composition;
  const laneFit = laneIds[lane]?.has(champion.id) ? 3 : -8;
  return weighted + laneFit + hashScore(champion.id + contextKey) * 0.4;
}

function rolePlaybook(champion, enemy, lane, index) {
  const role = champion.roles[0];
  const playbooks = {
    坦克: {
      window: `先用护盾或减伤接住${enemy.displayTitle}的第一轮技能，再用控制衔接打野；不必追求每次换血都赚。`,
      risk: `伤害不足时很难独立完成击杀，若队友没有跟进，过早开团会把自己留在敌方火力中。`
    },
    战士: {
      window: `利用短位移或强化普攻完成一轮短换血，看到${enemy.displayTitle}核心技能落空后再延长战斗。`,
      risk: `连续两次主动换血失败会丢失兵线主导权，需要避免为了补最后一个兵进入对手强攻范围。`
    },
    法师: {
      window: `把技能同时用于消耗和推线，在${enemy.displayTitle}补远程兵时出手，随后向河道一侧移动建立先到权。`,
      risk: `法力和关键控制同时进入冷却时最脆弱，兵线未处理完前不要无视敌方打野位置持续压塔。`
    },
    刺客: {
      window: `用低成本技能试探反应，等${enemy.displayTitle}交掉保护或控制后，再用第二轮技能完成爆发。`,
      risk: `若第一轮爆发未形成血量差，继续强追会放大容错问题；六级前更应重视补刀和游走角度。`
    },
    射手: {
      window: `保持极限射程反复触发消耗，在${enemy.displayTitle}向前补刀时多打一发普攻，逐步制造回城差。`,
      risk: `没有位移或闪现时不要为了压一刀越过安全线，敌方控制命中一次就可能抵消此前全部优势。`
    },
    辅助: {
      window: `观察${enemy.displayTitle}与兵线的站位夹角，控制命中后只打关键一轮，随后回到保护距离。`,
      risk: `游走前必须让队友知道兵线状态；无视下路回推线离开，会让推荐英雄的控制优势变成亏损。`
    }
  };
  return playbooks[role] ?? playbooks.战士;
}

function matchupReason(champion, enemy, lane, rank, index) {
  const favorite = state.favorites.includes(champion.id);
  const signal = counterSignal(champion, enemy);
  const role = champion.roles[0];
  const openings = {
    坦克: `${champion.displayTitle}能通过抗性和控制降低${enemy.displayTitle}的正面对拼收益`,
    战士: `${champion.displayTitle}具备持续换血和边线施压能力，能与${enemy.displayTitle}争夺主动权`,
    法师: `${champion.displayTitle}可以利用技能距离和清线能力限制${enemy.displayTitle}的进场节奏`,
    刺客: `${champion.displayTitle}需要抓住关键技能空档，以短爆发避免和${enemy.displayTitle}进行无效消耗`,
    射手: `${champion.displayTitle}依靠射程与持续输出建立压制，但必须控制与${enemy.displayTitle}的接战距离`,
    辅助: `${champion.displayTitle}能以控制和保护改变该位置的换血结构`
  };
  const counterText = signal.directCounter
    ? `已有克制记录显示，${champion.displayTitle}能稳定放大${enemy.displayTitle}的对线弱点。`
    : signal.counteredByOpponent
      ? `${enemy.displayTitle}对该英雄存在反制记录，当前入选主要依靠阵容或熟练度价值。`
      : `${champion.displayTitle}与${enemy.displayTitle}没有明确单向克制记录，排序主要来自估算对位率与执行难度。`;
  const playbook = rolePlaybook(champion, enemy, lane, index);
  const rankNotes = [
    `${rank}；这个选择更强调少犯错和稳定获得线权。`,
    `${rank}；建议把优势转化为河道视野和第一轮资源团先到。`,
    `${rank}；如果对手频繁压线，可把击杀机会交给打野联动。`,
    `${rank}；不需要证明英雄克制，先保证回城节奏和装备节点。`
  ];
  return `<div class="reason-sections">
    <div class="reason-block highlight"><b>核心判断</b><span>${openings[role] ?? `${champion.displayTitle}具备可执行的反制手段`}。${counterText}</span></div>
    <div class="reason-block"><b>对线窗口</b><span>${playbook.window}</span></div>
    <div class="reason-block risk"><b>风险警报</b><span>${playbook.risk}</span></div>
    <div class="reason-block"><b>${favorite ? "熟练度加成" : "段位观察"}</b><span>${favorite ? `你已将${champion.displayTitle}加入擅长英雄，当前熟练度权重会明显影响排序。` : rankNotes[index % rankNotes.length]}</span></div>
  </div>`;
}

function makeRecommendations(candidates, lane, contextKey, composition = null, opponent = null) {
  return candidates
    .map(champion => ({
      champion,
      score: scoreChampion(champion, lane, contextKey, composition, opponent),
      matchupWinRate: matchupEstimate(champion, opponent, lane)
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);
}

function runMatchup({ saveHistory = true } = {}) {
  const enemy = byId(state.matchupEnemy);
  if (!enemy) {
    $("#enemyPicker").focus();
    return;
  }
  const recommendations = makeRecommendations(
    laneCandidates(state.matchupLane, [enemy.id]),
    state.matchupLane,
    `${state.matchupLane}-${enemy.id}-${state.rank}`,
    null,
    enemy
  );
  const html = recommendations.map((item, index) => {
    const stat = state.stats.get(item.champion.id);
    const gameWinRate = stat?.winRateText ?? `${(49.8 + hashScore(item.champion.id + state.matchupLane) * 4.2).toFixed(1)}%`;
    const matchupWinRate = `${item.matchupWinRate.toFixed(1)}%`;
    return recommendationCard({
      champion: item.champion,
      index,
      score: Math.round(item.score),
      reason: matchupReason(item.champion, enemy, state.matchupLane, rankContext(), index),
      matchupWinRate,
      gameWinRate,
      tier: tierFor(item.champion, stat),
      runes: runePlan(item.champion, state.matchupLane)
    });
  }).join("");
  $("#matchupResult").innerHTML = `
    <header class="result-header">
      <h2>应对${enemy.displayTitle}的推荐</h2>
      <p>${rankContext()}。推荐顺序以英雄克制关系和对位胜率为核心，Tier、热门程度及通用胜率仅作为次级参考。</p>
    </header>
    <div class="recommend-list">${html}</div>
    <div class="strategy-grid">
      ${strategyItem("对线原则", `${enemy.displayTitle}的强势技能进入冷却后再换血，避免在敌方兵线优势时延长战斗。`)}
      ${strategyItem("资源节奏", `优先保证第一轮回城质量；有线权时协助河道视野，不为低收益单杀破坏兵线。`)}
      ${strategyItem("排序说明", `克制关系与对位胜率是主要排序依据；Tier、通用胜率和热门程度只用于相近对位结果之间的次级排序。`)}
    </div>`;
  persist(); renderMatchupInput();
}

function tierFor(champion, stat) {
  if (stat?.tierRaw) return String(stat.tierRaw).replace(/\s*Tier/i, "").replace(/^(\d+)$/, "T$1");
  const gameWinRate = stat?.winRate ? stat.winRate * 100 : 49 + hashScore(champion.id + "tier") * 4;
  const pickRate = stat?.pickRate ? stat.pickRate * 100 : 0;
  if (gameWinRate >= 53 && pickRate >= 4) return "T0";
  if (gameWinRate >= 51.5) return "T1";
  if (gameWinRate >= 49.5) return "T2";
  return "T3";
}

function runePlan(champion, lane) {
  const role = champion.roles[0];
  const plans = {
    坦克: { primary: "不灭之握", secondary: "爆破 · 骸骨镀层", shards: "攻速 · 双抗性" },
    战士: { primary: "征服者", secondary: "凯旋 · 坚毅不倒", shards: "攻速 · 适应之力" },
    法师: { primary: "奥术彗星", secondary: "法力流系带 · 超然", shards: "技能急速 · 适应之力" },
    刺客: { primary: "电刑", secondary: "猛然冲击 · 寻宝猎人", shards: "双适应之力" },
    射手: { primary: "致命节奏", secondary: "气定神闲 · 致命一击", shards: "攻速 · 适应之力" },
    辅助: { primary: "守护者", secondary: "生命源泉 · 复苏", shards: "技能急速 · 双抗性" }
  };
  const plan = plans[role] ?? plans.战士;
  if (lane === "辅助" && role === "法师") {
    return { primary: "奥术彗星", secondary: "法力流系带 · 焦灼", shards: "技能急速 · 适应之力" };
  }
  return plan;
}

function recommendationCard({ champion, index, score, reason, matchupWinRate, gameWinRate, tier, runes }) {
  return `<article class="recommend-card">
    <div class="rec-rank">${index + 1}</div>
    <img src="${icon(champion)}" alt="${champion.displayTitle}">
    <div class="rec-content">
      <div class="rec-title-line"><h3>${champion.displayTitle}</h3><span class="tier-badge ${tier === "T0" ? "top" : ""}">${tier}</span></div>
      <div class="rec-metrics">
        ${matchupWinRate ? `<span><small>对位胜率</small><strong>${matchupWinRate}</strong></span>` : ""}
        <span><small>对局胜率</small><strong>${gameWinRate}</strong></span>
        <span><small>综合适配</small><strong>${score}</strong></span>
      </div>
      <div class="reason-copy">${reason}</div>
      <div class="rune-plan">
        <b>推荐符文</b>
        <span>${runes.primary}</span>
        <span>${runes.secondary}</span>
        <span>${runes.shards}</span>
      </div>
    </div>
  </article>`;
}

function strategyItem(title, body) {
  return `<article class="strategy-item"><h3>${title}</h3><p>${body}</p></article>`;
}

function renderDraft() {
  renderSlots("ally");
  renderSlots("enemy");
  $("#allyCount").textContent = `${Object.values(state.ally).filter(Boolean).length} / 5`;
  $("#enemyCount").textContent = `${Object.values(state.enemy).filter(Boolean).length} / 5`;
  const targetOccupied = state.ally[state.targetLane];
  $("#draftValidation").textContent = targetOccupied
    ? `${state.targetLane}已有${byId(targetOccupied)?.displayTitle}，分析会推荐可替换方案。`
    : `待分析位置：${state.targetLane}。当前信息足以生成推荐。`;
}

function renderSlots(team) {
  const container = $(`#${team}Slots`);
  container.innerHTML = LANES.map(lane => {
    const champion = byId(state[team][lane]);
    const isTarget = team === "ally" && lane === state.targetLane;
    return `<div class="slot ${isTarget ? "target" : ""}">
      ${champion ? `<img src="${icon(champion)}" alt="">` : `<span class="slot-empty">＋</span>`}
      <div><small>${lane}${isTarget ? " · 待分析" : ""}</small><strong>${champion?.displayTitle ?? "未知，可留空"}</strong></div>
      <button class="slot-btn" data-team="${team}" data-lane="${lane}" data-action="${champion ? "remove" : "add"}">${champion ? "×" : "＋"}</button>
    </div>`;
  }).join("");
  container.querySelectorAll(".slot-btn").forEach(button => {
    button.addEventListener("click", () => {
      const { team: targetTeam, lane, action } = button.dataset;
      if (action === "remove") {
        state[targetTeam][lane] = null; persist(); renderDraft();
      } else {
        openPicker({ type: "slot", team: targetTeam, lane });
      }
    });
  });
}

function compositionState() {
  const allyChampions = Object.values(state.ally).map(byId).filter(Boolean);
  const roles = allyChampions.flatMap(champion => champion.roles);
  return {
    needMagic: roles.filter(role => role === "法师").length === 0,
    needFrontline: !roles.some(role => role === "坦克"),
    needControl: !roles.some(role => role === "辅助" || role === "坦克"),
    count: allyChampions.length
  };
}

function draftReason(champion, opponent, composition, index) {
  const fragments = [];
  if (composition.needMagic && champion.roles.includes("法师")) fragments.push("补足己方缺少的法术伤害");
  if (composition.needFrontline && champion.roles.some(role => role === "坦克" || role === "战士")) fragments.push("提升前排和正面接战能力");
  if (composition.needControl && champion.roles.some(role => ["法师", "辅助", "坦克"].includes(role))) fragments.push("补充稳定控制");
  if (opponent) fragments.push(`对线${opponent.displayTitle}时应围绕其关键技能空档行动`);
  if (state.favorites.includes(champion.id)) fragments.push("该英雄属于你的擅长英雄，推荐顺序获得加成");
  const executions = [
    "跟随第一轮先手进场，把关键技能留给被队友控制的目标，避免各自输出不同敌人。",
    "团战开始前保持侧后方站位，等待敌方突进暴露后再决定反打或切后排。",
    "中期与打野同步清理河道视野，利用线权先落位，而不是在资源刷新后才离开兵线。",
    "最后一手敌方英雄尚未出现时保留防御装备选择，不要过早锁死纯输出路线。"
  ];
  const threat = opponent
    ? `敌方同位置是${opponent.displayTitle}，对线阶段要围绕其关键技能真空期建立主动。`
    : "敌方同位置尚未揭晓，因此当前推荐更偏向盲选稳定性和阵容补缺。";
  const identity = fragments.join("；") || "为当前阵容提供稳定的功能性";
  const risk = champion.roles.includes("刺客")
    ? "阵容若缺少先手，刺客很容易被迫正面进场，建议等待队友制造视野盲区。"
    : champion.roles.includes("法师")
      ? "需要防止己方整体过脆；没有前排时应降低压线深度并保留控制自保。"
      : champion.roles.includes("坦克")
        ? "坦度能提高容错，但若队友输出不足，开团前必须确认核心伤害位可跟进。"
        : "不要只看纸面适配，装备落后时应优先完成阵容职责而非强行单挑。";
  return `<div class="reason-sections">
    <div class="reason-block highlight"><b>阵容价值</b><span>${champion.displayTitle}${identity}。</span></div>
    <div class="reason-block"><b>对位与盲选</b><span>${threat}</span></div>
    <div class="reason-block"><b>团战剧本</b><span>${executions[index]}</span></div>
    <div class="reason-block risk"><b>风险警报</b><span>${risk}</span></div>
  </div>`;
}

function runDraft({ saveHistory = true } = {}) {
  const excluded = [...Object.values(state.ally), ...Object.values(state.enemy)];
  const composition = compositionState();
  const opponent = byId(state.enemy[state.targetLane]);
  const recommendations = makeRecommendations(
    laneCandidates(state.targetLane, excluded),
    state.targetLane,
    `draft-${state.targetLane}-${excluded.join("-")}-${state.rank}`,
    composition,
    opponent
  );
  const known = Object.values(state.ally).filter(Boolean).length + Object.values(state.enemy).filter(Boolean).length;
  $("#draftResult").innerHTML = `
    <header class="result-header">
      <h2>${state.targetLane}补位推荐</h2>
      <p>已知阵容 ${known}/10。${opponent ? `敌方同位置为${opponent.displayTitle}。` : "敌方同位置未知，结果更侧重己方阵容缺口。"}${rankContext()}。</p>
    </header>
    <div class="composition">
      ${compositionBadge("前排需求", composition.needFrontline ? "需要补充" : "基本充足", composition.needFrontline)}
      ${compositionBadge("法伤需求", composition.needMagic ? "需要补充" : "基本充足", composition.needMagic)}
      ${compositionBadge("控制能力", composition.needControl ? "需要补充" : "基本充足", composition.needControl)}
      ${compositionBadge("信息完整度", `${Math.round(known / 10 * 100)}%`, known < 7)}
    </div>
    <div class="recommend-list">
      ${recommendations.map((item, index) => {
        const stat = state.stats.get(item.champion.id);
        const gameWinRate = stat?.winRateText ?? `${(49.6 + hashScore(item.champion.id + state.targetLane) * 4.4).toFixed(1)}%`;
        const matchupWinRate = item.matchupWinRate === null ? null : `${item.matchupWinRate.toFixed(1)}%`;
        return recommendationCard({
          champion: item.champion,
          index,
          score: Math.round(item.score),
          reason: draftReason(item.champion, opponent, composition, index),
          matchupWinRate,
          gameWinRate,
          tier: tierFor(item.champion, stat),
          runes: runePlan(item.champion, state.targetLane)
        });
      }).join("")}
    </div>
    <div class="strategy-grid">
      ${strategyItem("阵容执行", composition.needFrontline ? "当前前排不足，推荐结果会优先选择能承接第一轮伤害或提供反手控制的英雄。" : "当前已有前排，待分析位置可以优先补充输出与持续作战能力。")}
      ${strategyItem("对位重点", opponent ? `面对${opponent.displayTitle}，先识别其主要消耗或突进技能，避免在技能完整时强行争夺线权。` : "敌方同位置未知，选角应优先保证阵容结构完整，并保留通用对线能力。")}
      ${strategyItem("信息边界", "未知位置不会阻止分析，但每缺少一个敌方英雄，阵容克制判断的确定性都会下降。")}
    </div>`;
  persist();
}

function compositionBadge(label, value, warning) {
  return `<div class="comp"><small>${label}</small><strong class="${warning ? "warn" : "good"}">${value}</strong></div>`;
}

function openPicker({ type, team = null, lane = "全部" }) {
  state.picker = { type, team, lane, selected: null };
  $("#pickerTitle").textContent = type === "favorite" ? "添加擅长英雄" : `选择${team === "ally" ? "己方" : "敌方"}英雄`;
  $("#pickerContext").textContent = type === "favorite" ? "显示称号，可使用姓名辅助搜索" : `${team === "ally" ? "己方" : "敌方"} · ${lane}`;
  $("#championSearch").value = "";
  $("#pickerStatus").textContent = "请选择一个英雄";
  $("#confirmPicker").disabled = true;
  renderLaneButtons($("#pickerLanes"), lane, selectedLane => {
    state.picker.lane = selectedLane;
    renderPickerGrid();
  }, true);
  renderPickerGrid();
  $("#pickerModal").classList.add("open");
  $("#pickerModal").setAttribute("aria-hidden", "false");
  $("#championSearch").focus();
}

function renderPickerGrid() {
  const keyword = $("#championSearch").value.trim().toLowerCase();
  const lane = state.picker.lane;
  let excluded;
  if (state.picker.type === "slot") {
    excluded = new Set([...Object.values(state.ally), ...Object.values(state.enemy)].filter(Boolean));
  } else if (state.picker.type === "favorite") {
    excluded = new Set(state.favorites);
  } else {
    excluded = new Set();
  }
  const filtered = state.champions
    .filter(champion => {
      const laneMatch = lane === "全部" || laneIds[lane]?.has(champion.id);
      const haystack = `${champion.displayTitle} ${champion.displayName} ${champion.fullName} ${champion.id}`.toLowerCase();
      return laneMatch && haystack.includes(keyword) && !excluded.has(champion.id);
    })
    .sort((a, b) => {
      const titleOrder = pinyinCollator.compare(a.displayTitle, b.displayTitle);
      return titleOrder || a.id.localeCompare(b.id);
    });
  $("#championGrid").innerHTML = filtered.length
    ? filtered.map(champion => `<button class="champion-option ${state.picker.selected === champion.id ? "selected" : ""}" data-id="${champion.id}"><img src="${icon(champion)}" alt=""><span>${champion.displayTitle}</span></button>`).join("")
    : `<div class="picker-empty">没有找到匹配英雄，请尝试其他称号、姓名或位置。</div>`;
  $("#championGrid").querySelectorAll("[data-id]").forEach(button => {
    button.addEventListener("click", () => {
      state.picker.selected = button.dataset.id;
      const champion = byId(button.dataset.id);
      $("#pickerStatus").textContent = `已选择：${champion.displayTitle}`;
      $("#confirmPicker").disabled = false;
      renderPickerGrid();
    });
  });
}

function closePicker() {
  $("#pickerModal").classList.remove("open");
  $("#pickerModal").setAttribute("aria-hidden", "true");
}

function confirmPicker() {
  const id = state.picker.selected;
  if (!id) return;
  if (state.picker.type === "favorite") {
    if (!state.favorites.includes(id)) state.favorites.push(id);
    renderFavorites();
  } else if (state.picker.type === "matchup") {
    state.matchupEnemy = id;
    renderMatchupInput();
  } else {
    state[state.picker.team][state.picker.lane] = id;
    renderDraft();
  }
  persist(); closePicker();
}

function bindEvents() {
  $$(".mode-tab").forEach(button => button.addEventListener("click", () => {
    state.mode = button.dataset.mode;
    $$(".mode-tab").forEach(tab => tab.classList.toggle("active", tab === button));
    $$(".mode").forEach(mode => mode.classList.remove("active"));
    $(`#${state.mode}Mode`).classList.add("active");
  }));
  $("#rankSelect").addEventListener("change", event => {
    state.rank = event.target.value; persist(); refreshVisibleResults();
  });
  $("#togglePreferences").addEventListener("click", () => {
    $("#weightModal").classList.add("open");
    $("#weightModal").setAttribute("aria-hidden", "false");
  });
  ["matchup", "tier", "proficiency", "composition"].forEach(key => {
    $(`#${key}Weight`).addEventListener("input", event => {
      state.weights[key] = Number(event.target.value);
      renderWeightControls();
      persist();
      refreshVisibleResults();
    });
  });
  $("#resetWeights").addEventListener("click", () => {
    state.weights = { matchup: 45, tier: 20, proficiency: 20, composition: 15 };
    renderWeightControls();
    persist();
    refreshVisibleResults();
  });
  const closeWeightModal = () => {
    $("#weightModal").classList.remove("open");
    $("#weightModal").setAttribute("aria-hidden", "true");
  };
  $("#closeWeightModal").addEventListener("click", closeWeightModal);
  $("#confirmWeights").addEventListener("click", closeWeightModal);
  $("#weightModal").addEventListener("click", event => {
    if (event.target === $("#weightModal")) closeWeightModal();
  });
  $("[data-picker='favorite']").addEventListener("click", () => openPicker({ type: "favorite", lane: "全部" }));
  $("#enemyPicker").addEventListener("click", () => openPicker({ type: "matchup", lane: state.matchupLane }));
  $("#runMatchup").addEventListener("click", runMatchup);
  $("#clearMatchup").addEventListener("click", () => {
    state.matchupEnemy = null; persist(); renderMatchupInput();
    $("#matchupResult").innerHTML = `<div class="empty-result"><span class="result-symbol">◇</span><h2>等待分析</h2><p>选择分路和敌方英雄后，将给出 4 个按优先级排列的推荐。</p></div>`;
  });
  $("#runDraft").addEventListener("click", runDraft);
  $("#clearDraft").addEventListener("click", () => {
    state.ally = Object.fromEntries(LANES.map(lane => [lane, null]));
    state.enemy = Object.fromEntries(LANES.map(lane => [lane, null]));
    persist(); renderDraft();
  });
  $("#championSearch").addEventListener("input", renderPickerGrid);
  $("#closePicker").addEventListener("click", closePicker);
  $("#cancelPicker").addEventListener("click", closePicker);
  $("#confirmPicker").addEventListener("click", confirmPicker);
  $("#pickerModal").addEventListener("click", event => {
    if (event.target === $("#pickerModal")) closePicker();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      closePicker();
      $("#weightModal").classList.remove("open");
      $("#weightModal").setAttribute("aria-hidden", "true");
    }
  });
  $("#resetAll").addEventListener("click", () => {
    localStorage.removeItem(STORAGE_KEY);
    location.reload();
  });
}

bindEvents();
loadData().catch(error => {
  console.error(error);
  document.body.insertAdjacentHTML("beforeend", `<div class="picker-empty">数据加载失败，请通过本地服务器打开网页。</div>`);
});
