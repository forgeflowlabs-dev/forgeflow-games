// New-fight lane: the rig player in a scutum and full armour (spatha, scutum, galea, lorica, ocreae,
// manica), bought with test gold and equipped through the game's own hooks. STAGED (logged) for the
// "roll in a scutum" proof; the save is written so a reload keeps it.
(() => {
  const T = __FFG3D__.__test, inv = __FFG3D__.inventory;
  inv.gold = Math.max(inv.gold, 99999);
  for (const [k, id] of [["shield", "scutum"], ["armour", "galea"], ["armour", "lorica"], ["armour", "ocreae"], ["armour", "manica"], ["weapon", "spatha"]]) T.buy(k, id);
  for (const [s, id] of [["shield", "scutum"], ["helmet", "galea"], ["torso", "lorica"], ["legs", "ocreae"], ["arm", "manica"], ["weapon", "spatha"]]) T.equipItem(s, id);
  if (inv.save) inv.save();
  return JSON.stringify(inv.equipped);
})();
