/**
 * Keep Crusher - per-level shot budget + star thresholds, derived from the headless balance harness
 * (tools/write_tuning.mjs). ONE standard (see runtime/data/balance.js): budget = par + slack(op), par >= minShots(op).
 * Format: { opNumber: { limit (= budget), par, stars: [1-star, 2-star, 3-star score], best, median } }
 * "approximate: true" rows (hybrid/remove) were copied from the retune measurement, NOT re-measured.
 * Regenerate after any change to balance.js or the castles; never hand-edit one row.
 */
export const LEVEL_TUNING = {
 "retune": {
  "1": {
   "limit": 5,
   "par": 3,
   "stars": [
    2550,
    5900,
    7750
   ],
   "best": 3,
   "median": 3
  },
  "2": {
   "limit": 4,
   "par": 2,
   "stars": [
    2950,
    6950,
    9100
   ],
   "best": 2,
   "median": 3
  },
  "3": {
   "limit": 4,
   "par": 2,
   "stars": [
    3850,
    8950,
    11800
   ],
   "best": 2,
   "median": 3
  },
  "4": {
   "limit": 5,
   "par": 3,
   "stars": [
    3600,
    8350,
    11000
   ],
   "best": 3,
   "median": 3
  },
  "5": {
   "limit": 4,
   "par": 2,
   "stars": [
    3450,
    8050,
    10600
   ],
   "best": 2,
   "median": 3
  },
  "6": {
   "limit": 5,
   "par": 3,
   "stars": [
    3100,
    7200,
    9500
   ],
   "best": 3,
   "median": 3
  },
  "7": {
   "limit": 4,
   "par": 2,
   "stars": [
    2300,
    5350,
    7050
   ],
   "best": 2,
   "median": 3
  },
  "8": {
   "limit": 4,
   "par": 2,
   "stars": [
    4050,
    9400,
    12350
   ],
   "best": 2,
   "median": 5
  },
  "9": {
   "limit": 5,
   "par": 3,
   "stars": [
    4500,
    10500,
    13800
   ],
   "best": 3,
   "median": 3
  },
  "10": {
   "limit": 6,
   "par": 4,
   "stars": [
    5350,
    12500,
    16450
   ],
   "best": 4,
   "median": 9
  },
  "11": {
   "limit": 5,
   "par": 3,
   "stars": [
    4700,
    10950,
    14350
   ],
   "best": 3,
   "median": 3
  },
  "12": {
   "limit": 7,
   "par": 5,
   "stars": [
    4850,
    11350,
    14900
   ],
   "best": 5,
   "median": 7
  },
  "13": {
   "limit": 6,
   "par": 4,
   "stars": [
    3750,
    8750,
    11500
   ],
   "best": 4,
   "median": 4
  },
  "14": {
   "limit": 5,
   "par": 3,
   "stars": [
    3650,
    8550,
    11250
   ],
   "best": 3,
   "median": 4
  },
  "15": {
   "limit": 4,
   "par": 3,
   "stars": [
    4900,
    11400,
    14950
   ],
   "best": 3,
   "median": 7
  },
  "16": {
   "limit": 10,
   "par": 9,
   "stars": [
    4100,
    9600,
    12650
   ],
   "best": 9,
   "median": 9
  },
  "17": {
   "limit": 5,
   "par": 4,
   "stars": [
    3850,
    9050,
    11900
   ],
   "best": 4,
   "median": 4
  },
  "18": {
   "limit": 5,
   "par": 4,
   "stars": [
    3950,
    9200,
    12100
   ],
   "best": 4,
   "median": 5
  },
  "19": {
   "limit": 9,
   "par": 8,
   "stars": [
    4900,
    11400,
    15000
   ],
   "best": 8,
   "median": 8
  },
  "20": {
   "limit": 10,
   "par": 9,
   "stars": [
    8450,
    19750,
    26000
   ],
   "best": 9,
   "median": 10
  }
 },
 "hybrid": {
  "1": {
   "limit": 5,
   "par": 3,
   "stars": [
    2550,
    5900,
    7750
   ],
   "best": 3,
   "median": 3,
   "approximate": true
  },
  "2": {
   "limit": 4,
   "par": 2,
   "stars": [
    2950,
    6950,
    9100
   ],
   "best": 2,
   "median": 3,
   "approximate": true
  },
  "3": {
   "limit": 4,
   "par": 2,
   "stars": [
    3850,
    8950,
    11800
   ],
   "best": 2,
   "median": 3,
   "approximate": true
  },
  "4": {
   "limit": 5,
   "par": 3,
   "stars": [
    3600,
    8350,
    11000
   ],
   "best": 3,
   "median": 3,
   "approximate": true
  },
  "5": {
   "limit": 4,
   "par": 2,
   "stars": [
    3450,
    8050,
    10600
   ],
   "best": 2,
   "median": 3,
   "approximate": true
  },
  "6": {
   "limit": 5,
   "par": 3,
   "stars": [
    3100,
    7200,
    9500
   ],
   "best": 3,
   "median": 3,
   "approximate": true
  },
  "7": {
   "limit": 4,
   "par": 2,
   "stars": [
    2300,
    5350,
    7050
   ],
   "best": 2,
   "median": 3,
   "approximate": true
  },
  "8": {
   "limit": 4,
   "par": 2,
   "stars": [
    4050,
    9400,
    12350
   ],
   "best": 2,
   "median": 5,
   "approximate": true
  },
  "9": {
   "limit": 5,
   "par": 3,
   "stars": [
    4500,
    10500,
    13800
   ],
   "best": 3,
   "median": 3,
   "approximate": true
  },
  "10": {
   "limit": 6,
   "par": 4,
   "stars": [
    5350,
    12500,
    16450
   ],
   "best": 4,
   "median": 9,
   "approximate": true
  },
  "11": {
   "limit": 5,
   "par": 3,
   "stars": [
    4700,
    10950,
    14350
   ],
   "best": 3,
   "median": 3,
   "approximate": true
  },
  "12": {
   "limit": 7,
   "par": 5,
   "stars": [
    4850,
    11350,
    14900
   ],
   "best": 5,
   "median": 7,
   "approximate": true
  },
  "13": {
   "limit": 6,
   "par": 4,
   "stars": [
    3750,
    8750,
    11500
   ],
   "best": 4,
   "median": 4,
   "approximate": true
  },
  "14": {
   "limit": 5,
   "par": 3,
   "stars": [
    3650,
    8550,
    11250
   ],
   "best": 3,
   "median": 4,
   "approximate": true
  },
  "15": {
   "limit": 4,
   "par": 3,
   "stars": [
    4900,
    11400,
    14950
   ],
   "best": 3,
   "median": 7,
   "approximate": true
  },
  "16": {
   "limit": 10,
   "par": 9,
   "stars": [
    4100,
    9600,
    12650
   ],
   "best": 9,
   "median": 9,
   "approximate": true
  },
  "17": {
   "limit": 5,
   "par": 4,
   "stars": [
    3850,
    9050,
    11900
   ],
   "best": 4,
   "median": 4,
   "approximate": true
  },
  "18": {
   "limit": 5,
   "par": 4,
   "stars": [
    3950,
    9200,
    12100
   ],
   "best": 4,
   "median": 5,
   "approximate": true
  },
  "19": {
   "limit": 9,
   "par": 8,
   "stars": [
    4900,
    11400,
    15000
   ],
   "best": 8,
   "median": 8,
   "approximate": true
  },
  "20": {
   "limit": 10,
   "par": 9,
   "stars": [
    8450,
    19750,
    26000
   ],
   "best": 9,
   "median": 10,
   "approximate": true
  }
 },
 "remove": {
  "1": {
   "limit": 5,
   "par": 3,
   "stars": [
    2550,
    5900,
    7750
   ],
   "best": 3,
   "median": 3,
   "approximate": true
  },
  "2": {
   "limit": 4,
   "par": 2,
   "stars": [
    2950,
    6950,
    9100
   ],
   "best": 2,
   "median": 3,
   "approximate": true
  },
  "3": {
   "limit": 4,
   "par": 2,
   "stars": [
    3850,
    8950,
    11800
   ],
   "best": 2,
   "median": 3,
   "approximate": true
  },
  "4": {
   "limit": 5,
   "par": 3,
   "stars": [
    3600,
    8350,
    11000
   ],
   "best": 3,
   "median": 3,
   "approximate": true
  },
  "5": {
   "limit": 4,
   "par": 2,
   "stars": [
    3450,
    8050,
    10600
   ],
   "best": 2,
   "median": 3,
   "approximate": true
  },
  "6": {
   "limit": 5,
   "par": 3,
   "stars": [
    3100,
    7200,
    9500
   ],
   "best": 3,
   "median": 3,
   "approximate": true
  },
  "7": {
   "limit": 4,
   "par": 2,
   "stars": [
    2300,
    5350,
    7050
   ],
   "best": 2,
   "median": 3,
   "approximate": true
  },
  "8": {
   "limit": 4,
   "par": 2,
   "stars": [
    4050,
    9400,
    12350
   ],
   "best": 2,
   "median": 5,
   "approximate": true
  },
  "9": {
   "limit": 5,
   "par": 3,
   "stars": [
    4500,
    10500,
    13800
   ],
   "best": 3,
   "median": 3,
   "approximate": true
  },
  "10": {
   "limit": 6,
   "par": 4,
   "stars": [
    5350,
    12500,
    16450
   ],
   "best": 4,
   "median": 9,
   "approximate": true
  },
  "11": {
   "limit": 5,
   "par": 3,
   "stars": [
    4700,
    10950,
    14350
   ],
   "best": 3,
   "median": 3,
   "approximate": true
  },
  "12": {
   "limit": 7,
   "par": 5,
   "stars": [
    4850,
    11350,
    14900
   ],
   "best": 5,
   "median": 7,
   "approximate": true
  },
  "13": {
   "limit": 6,
   "par": 4,
   "stars": [
    3750,
    8750,
    11500
   ],
   "best": 4,
   "median": 4,
   "approximate": true
  },
  "14": {
   "limit": 5,
   "par": 3,
   "stars": [
    3650,
    8550,
    11250
   ],
   "best": 3,
   "median": 4,
   "approximate": true
  },
  "15": {
   "limit": 4,
   "par": 3,
   "stars": [
    4900,
    11400,
    14950
   ],
   "best": 3,
   "median": 7,
   "approximate": true
  },
  "16": {
   "limit": 10,
   "par": 9,
   "stars": [
    4100,
    9600,
    12650
   ],
   "best": 9,
   "median": 9,
   "approximate": true
  },
  "17": {
   "limit": 5,
   "par": 4,
   "stars": [
    3850,
    9050,
    11900
   ],
   "best": 4,
   "median": 4,
   "approximate": true
  },
  "18": {
   "limit": 5,
   "par": 4,
   "stars": [
    3950,
    9200,
    12100
   ],
   "best": 4,
   "median": 5,
   "approximate": true
  },
  "19": {
   "limit": 9,
   "par": 8,
   "stars": [
    4900,
    11400,
    15000
   ],
   "best": 8,
   "median": 8,
   "approximate": true
  },
  "20": {
   "limit": 10,
   "par": 9,
   "stars": [
    8450,
    19750,
    26000
   ],
   "best": 9,
   "median": 10,
   "approximate": true
  }
 }
};
