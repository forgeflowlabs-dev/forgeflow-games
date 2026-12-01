// contention x fighters, on a paused scrum (conf_scrum SETUP must have run: __SW__)
export const VARIANTS = [
  { name: "alone, fighters shown" },
  { name: "alone, fighters hidden", page: "__SW__.hideFrom(0)", pageOff: "__SW__.hideFrom(99)" },
  { name: "CONTENDED, fighters shown", contender: true },
  { name: "CONTENDED, fighters hidden", contender: true, page: "__SW__.hideFrom(0)", pageOff: "__SW__.hideFrom(99)" },
];
