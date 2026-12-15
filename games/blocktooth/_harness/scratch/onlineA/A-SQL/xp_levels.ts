import { cumXpAt, xpToNext } from '../../../../src/core/config.ts';
for (const L of [35, 38, 45, 60, 80, 99, 150, 250]) console.log(`LV ${L}: cumXp ${Math.round(cumXpAt(L))} xpToNext ${xpToNext(L)}`);
