/* Made-up sample data for the preview. Nobody in here is real. Change any of it freely. */
window.ALLURA_SAMPLE = (function () {
  const now = Date.now() / 1000, HOUR = 3600, DAY = 86400;
  const at = (days, hour) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return d.getTime() / 1000; };
  let nextId = 1;
  const chat = (id, title, ago, turns, extra) => {
    const messages = [];
    turns.forEach(([ask, answer, meta], i) => {
      const t = now - ago - (turns.length - i) * 90, q = nextId++;
      messages.push({ id: q, conversation_id: id, role: "user", text: ask, origin: "phone", status: "done", reply_to: null, meta: {}, created_at: t });
      messages.push({ id: nextId++, conversation_id: id, role: "allura", text: answer, origin: "allura", status: "done", reply_to: q,
                      meta: Object.assign({ sources: [], size: "standard" }, meta || {}), created_at: t + 6 });
    });
    return { info: Object.assign({ id, title, created_at: now - ago - 900, updated_at: now - ago, kind: "chat", ref: "", messages: messages.length }, extra || {}), messages };
  };
  const block = (type, data, after) => ({ id: "b1", type, v: 1, data, at: after });

  const bread = "Those bananas are perfect for it. The browner they are, the sweeter it gets.";
  const plan = "Here's an easy way to spread it out so Saturday isn't a rush.";
  const compare = "A hand grinder is cheaper and quieter, and an electric one is quicker if you make several cups.";
  const chats = [
    chat("a1b2c3d4e5f60718", "Banana bread and Saturday", 300, [
      ["I have three really brown bananas, what should I make", bread, { blocks: [block("recipe", {
        title: "Simple banana bread", minutes: 65, servings: 8,
        ingredients: ["3 ripe bananas", "1/3 cup melted butter", "3/4 cup sugar", "1 egg", "1 tsp baking soda", "1 1/2 cups flour"],
        steps: [{ text: "Mash the bananas and stir in the butter, sugar and egg." }, { text: "Fold in the baking soda and flour." }, { text: "Bake at 350 \u00b0F until a toothpick comes out clean.", minutes: 55 }] }, bread.length)] }],
      ["remind me to buy flour tomorrow at 9", "Okay, I'll remind you to buy flour tomorrow at 9:00 AM.", { actions: [{ icon: "\u23f0", kind: "reminder", text: "Reminder set: buy flour (tomorrow at 9:00 AM)" }] }],
      ["can you plan my saturday around the baking", plan, { blocks: [block("day_plan", { title: "Saturday", items: [
        { time: "9 AM", text: "Pick up flour" }, { time: "10 AM", text: "Mix and bake" }, { time: "12 PM", text: "Let it cool, have lunch" }, { time: "3 PM", text: "Walk with Sam" }] }, plan.length)] }],
    ]),
    chat("b1b2c3d4e5f60718", "Hand or electric grinder", 5 * HOUR, [
      ["is a hand coffee grinder better than an electric one", compare, { blocks: [block("comparison", { items: ["Hand", "Electric"], rows: [
        { label: "Speed", values: ["About a minute", "A few seconds"] }, { label: "Noise", values: ["Quiet", "Loud"] }, { label: "Good for", values: ["One or two cups", "A full pot"] }] }, compare.length)] }],
      ["remember that I like light roast", "Got it, light roast for you.", { blocks: [block("memory_saved", { items: ["coffee: light roast"] }, 28)], actions: [{ icon: "\ud83e\udde0", kind: "memory", text: "Saved to memory: coffee: light roast" }] }],
    ]),
    chat("c1b2c3d4e5f60718", "Why the sky is blue", DAY, [
      ["why is the sky blue", "Air scatters blue light from the sun much more than red light, so blue reaches your eyes from every direction. At sunset the light passes through more air, most of the blue is scattered away, and you see the reds and oranges."],
    ]),
    chat("d1b2c3d4e5f60718", "Back garden", 2 * HOUR, [
      ["find out which vegetables are easy for a beginner", "I started a thread for that. Lettuce, radishes and beans are the usual first picks."],
    ], { kind: "project", ref: "1" }),
  ];

  const thread = (id, title, state, ago, last) => ({ id, title, state, last, messages: 4, updated_at: now - ago, created_at: now - ago - HOUR, parent_id: "d1b2c3d4e5f60718", parent_title: "Back garden", parent_kind: "project" });
  const garden = [thread("e1b2c3d4e5f60718", "Raised bed sizes", "working", 200, ""), thread("e2b2c3d4e5f60718", "Easy vegetables to start with", "done", 2 * HOUR, "Lettuce, radishes and beans are the usual first picks.")];
  const item = (id, text, done, more) => Object.assign({ id, text, done: !!done, created_at: now - DAY }, more || {});
  const memory = (id, key, value, category) => ({ id, key, value, category, created_at: now - id * DAY, source: "You said it in a chat", updated_at: null, was: "" });
  const knowledge = [
    { id: 1, topic: "Raised garden beds", summary: "Most vegetables do well in beds 6 to 12 inches deep.", confidence: .84, sources: ["example.com", "example.org"], created_at: now - DAY },
    { id: 2, topic: "Coffee grinders", summary: "Burr grinders make a more even grind than blade grinders.", confidence: .9, sources: ["example.com"], created_at: now - 2 * DAY }];
  const drawing = (id, title, svg) => ({ id, kind: "drawing", origin: "created", title, svg, version: 1, versions: 1, chat: "Drawings", at: now - DAY, credit: "" });
  const wrap = (inner) => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#1D1733"/>' + inner + "</svg>";

  return {
    account: { username: "alex", display_name: "Alex", is_admin: true, owner: true, permissions: { research: true, memory: true, notes_timers: true, wake: true, voice: true } },
    version: "0.2.100",
    chats,
    /* what she "answers" when a visitor types in the preview */
    reply: "This is only a preview of how I look, so I'm not really thinking here. Set me up on your own PC and we can talk for real.",
    /* the question ?play=1 asks by itself */
    play: { ask: "what should I plant first", answer: "Start with **lettuce, radishes and beans**. They come up quickly and forgive a missed watering, so you'll have something to pick within a few weeks." },
    pages: {
      topics: { topics: [{ topic: "Baking", count: 6 }, { topic: "Coffee", count: 4 }, { topic: "Garden", count: 3 }] },
      planning: {
        goals: [item(1, "Grow my own salad"), item(2, "Read two books this month")],
        tasks: [item(3, "Order garden soil"), item(4, "Fix the squeaky gate", true)],
        reminders: [item(5, "Buy flour", false, { kind: "reminder", due: "tomorrow at 9:00 AM", due_at: at(1, 9) }), item(6, "Water the plants", false, { kind: "reminder", due: "", due_at: at(3, 18) })],
        lists: [{ name: "grocery", items: [item(7, "Flour"), item(8, "Butter"), item(9, "Bananas", true)] }, { name: "packing", items: [item(10, "Rain jacket"), item(11, "Phone charger")] }],
        projects: [{ id: 1, name: "Back garden", goal: "A small vegetable patch", done: false, created_at: now - 5 * DAY, threads: garden }, { id: 2, name: "Weekend trip", goal: "Two nights by the lake", done: false, created_at: now - 2 * DAY, threads: [] }],
        persistent: true },
      threads: { threads: garden },
      research: { web_enabled: true, chats: [{ id: "f1b2c3d4e5f60718", title: "How deep should a raised bed be?", messages: 1, updated_at: now - DAY }] },
      research_chat: { web_enabled: true, chats: [], chat: { id: "f1b2c3d4e5f60718", title: "How deep should a raised bed be?" }, items: [{ question: "How deep should a raised bed be?", report: {
        topic: "Raised bed depth", depth: "standard", confidence: "high", timestamp: now - DAY,
        writeup: "Most vegetables do well in a bed **6 to 12 inches** deep [1]. Carrots and other long roots like closer to 12 inches or more [2].",
        sources: [{ title: "Sample gardening guide", source_name: "example.com", url: "https://example.com/", category: "guide" }, { title: "Sample root vegetable notes", source_name: "example.org", url: "https://example.org/", category: "guide" }],
        quotes: [], claims: [], contradictions: [], viewpoints: [], official_statements: [], uncertainties: [], limitations: [], queries: [], failed_sources: [] } }] },
      activity: {
        tasks: [{ id: 1, kind: "research", title: "How deep should a raised bed be?", state: "done", progress: "", updated_at: now - DAY, open: false }],
        activity: [{ id: 3, at: now - 300, kind: "reminder", text: "Reminder set: buy flour", ref: "" }, { id: 2, at: now - 5 * HOUR, kind: "memory", text: "Saved to memory: coffee: light roast", ref: "" }, { id: 1, at: now - DAY, kind: "research", text: "Researched raised bed depth", ref: "" }],
        pc: { free_gb: 6.2, total_gb: 16, cpu: null, temp_c: 48, heat: "ok", waiting: "", job: "" } },
      fixes: { items: [], counts: {}, down: 0, up: 5, days: 14, lessons: [] },
      memory: {
        stats: { memories: 5, knowledge: 2, preferences: 2, session_turns: 6, session_turn_limit: 24, last_updated: now - 5 * HOUR },
        memories: [memory(1, "coffee", "light roast", "preference"), memory(2, "favorite color", "teal", "preference"), memory(3, "garden", "wants a small vegetable patch", "fact"), memory(4, "friend", "Sam likes long walks", "fact"), memory(5, "baking", "bakes banana bread on Saturdays", "fact")],
        knowledge, facts: [], context: [], topics: [{ topic: "Baking", count: 6 }, { topic: "Coffee", count: 4 }, { topic: "Garden", count: 3 }] },
      learning: { status: { available: true, confidence_threshold: .6, knowledge_entries: 2 }, knowledge, web_enabled: true },
      assets: { deleted: [], parts: [], assets: [
        drawing("d1", "Night hills", wrap('<circle cx="145" cy="52" r="22" fill="#CDBBFF"/><path d="M0 150Q50 90 105 140T200 120V200H0Z" fill="#8C6CFF"/><path d="M0 175Q70 130 200 170V200H0Z" fill="#4B3794"/>')),
        drawing("d2", "Potted plant", wrap('<path d="M100 130V70M100 95Q70 90 65 60Q98 62 100 95M100 80Q130 74 137 44Q104 46 100 80" stroke="#7EE0A8" stroke-width="5" fill="#2F6E50"/><path d="M68 130h64l-9 44H77Z" fill="#F5C26B"/>'))] },
      settings: {
        values: { "user.name": "Alex", units: "imperial", "location.home": "Denver, CO", "location.allow_ip_lookup": false, "research.enable_web": true, "research.max_fetch_pages": 4, "research.timeout_seconds": 8, "model.voice": "fast", "brief.enabled": true, "voice.enabled": false, "link.enabled": true, "link.require_device_approval": true, "research.searxng_url": null },
        secrets: {}, editable: ["user.name", "units", "location.home", "location.allow_ip_lookup", "research.enable_web", "research.max_fetch_pages", "research.timeout_seconds", "model.voice", "brief.enabled"],
        model: "Fast", voice_models: [{ value: "fast", label: "Fast", size_mb: 1100 }, { value: "careful", label: "Careful", size_mb: 2000 }],
        advice: { pc: "Sample PC, 8 cores, 16 GB of memory", fits: { fast: "runs well here", careful: "runs well here" }, best: "fast", best_label: "Fast", largest_gb: 4 } },
      about: { online: true, version: "0.2.100", model: "Fast", departments: ["learning", "location", "memory", "research", "tools"], tools: ["notes", "timer", "weather", "math", "units"], owner: true },
    },
  };
})();
