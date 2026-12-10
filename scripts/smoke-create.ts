import { campaignApi } from "../src/campaign/api.js";
import { loadCampaign } from "../src/campaign/store.js";
import { derive, renderSheet } from "../src/rules/derive.js";
const root = "/tmp/dnd-test-campaigns";
const api = campaignApi(root);
const lib = await api.library();
console.log("library:", lib.campaigns.map(c => c.slug), lib.characters.length, "characters");
const { slug } = await api.create({ name: "Smoke Test", mode: "agent-dm", prompt: "", partySize: 2, libraryCampaign: "under-brackenford", libraryCharacter: "kestrel-vane", libraryParty: true });
console.log("created", slug);
const store = await loadCampaign(slug, root);
console.log("campaign:", JSON.stringify(store.campaign));
const chars = await store.listCharacters();
for (const c of chars) { const d = derive(c); console.log(`- ${c.id}: ${c.name} ${c.species} ${c.classes[0].class} L${c.classes[0].level} HP ${c.hp.current}/${c.hp.max} AC ${d.ac} controller=${c.controller} backstory=${c.personality.backstory.length}ch warnings=${JSON.stringify(d.warnings)}`); }
console.log((await store.readWorld()).slice(0, 300));
console.log("notes:", (await store.readDmNotes("notes")).length, "secrets:", (await store.readDmNotes("secrets")).length, "npcs:", (await store.readDmNotes("npcs")).length);
console.log(renderSheet(chars[0], derive(chars[0])).slice(0, 1500));
// second: generated (non-library) human-dm campaign
const r2 = await api.create({ name: "Gen Test", mode: "human-dm", prompt: "A cursed lighthouse", partySize: 3 });
const s2 = await loadCampaign(r2.slug, root);
for (const c of await s2.listCharacters()) console.log(`- ${c.id}: ${c.name} ${c.species} ${c.classes[0].class} backstory=${c.personality.backstory.length}ch`);
console.log("list:", await api.list());
