const ADSENSE_ID = "ca-pub-2057098005458261";
const ADSENSE_ENABLED = true;
const ADSENSE_SLOTS = {
header: "REPLACE_WITH_SLOT_ID",
converter: "REPLACE_WITH_SLOT_ID",
sidebar: "REPLACE_WITH_SLOT_ID",
"below-converter": "REPLACE_WITH_SLOT_ID",
"between-faq-about": "REPLACE_WITH_SLOT_ID",
content: "REPLACE_WITH_SLOT_ID",
"content-top": "REPLACE_WITH_SLOT_ID",
"content-middle": "REPLACE_WITH_SLOT_ID",
"content-bottom": "REPLACE_WITH_SLOT_ID",
leaderboard: "REPLACE_WITH_SLOT_ID",
"sitemap-top": "REPLACE_WITH_SLOT_ID"
};
window.UC_ADSENSE = {
publisherId: ADSENSE_ID,
enabled: ADSENSE_ENABLED,
slots: ADSENSE_SLOTS
};
// Set src/verified only after the CMP is published and tested on the live site.
window.UC_CMP = { verified: false, src: "" };
