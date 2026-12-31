// Richtwerte je Auto: nutzbarer Akku (kWh), Verbrauch gemischt mit etwas Reserve (kWh/100 km),
// min = Schnellladen von 10 auf 80 % in Minuten, kw = höchste Ladeleistung. Akku und Verbrauch lassen sich in der App ändern.
// heizt = Weg zum Vorheizen der Batterie im Menü des Autos. Nur diese Autos bekommen es im Ladeplan.
// Neues Auto: eine Zeile ergänzen. Nur Autos mit CCS-Anschluss.
const a = (id, name, akku, verbrauch, min, kw, heizt) => ({ id, name, akku, verbrauch, min, kw, heizt }), VW = ["Laden", "Optimieren", "Batterieheizung starten"];
export const AUTOS = [
  a("buzz", "VW ID. Buzz", 77, 24, null, 170, VW),
  a("q4", "Audi Q4 e-tron", 77, 21, 29, 175),
  a("i4", "BMW i4 eDrive40", 81, 19.5, 31, 205),
  a("ix1", "BMW iX1", 65, 20, 29, 130),
  a("born58", "Cupra Born 58 kWh", 58, 18.5, 34, 124),
  a("spring", "Dacia Spring", 25, 16, 45, 34),
  a("500e", "Fiat 500e 42 kWh", 37.3, 17.5, 25, 85),
  a("ioniq5", "Hyundai Ioniq 5 (77 kWh)", 74, 20.5, 17, 233),
  a("kona64", "Hyundai Kona 64 kWh", 64, 18, 44, 77),
  a("ev6", "Kia EV6 (77 kWh)", 74, 20, 17, 233),
  a("niro64", "Kia Niro EV", 64.8, 18.5, 43, 80),
  a("mg4", "MG4 64 kWh", 61.7, 19, 28, 140),
  a("corsa", "Opel Corsa Electric 50 kWh", 46.3, 17.5, 28, 100),
  a("mokka", "Opel Mokka Electric 50 kWh", 46.3, 19, 28, 100),
  a("e208", "Peugeot e-208 50 kWh", 46.3, 17.5, 28, 100),
  a("megane", "Renault Megane E-Tech", 60, 18, 37, 130),
  a("r5", "Renault 5 E-Tech 52 kWh", 52, 17.5, 33, 100),
  a("zoe", "Renault Zoe ZE50 (mit CCS)", 52, 18, 56, 46),
  a("enyaq", "Škoda Enyaq 80/85", 77, 20, 29, 175),
  a("model3", "Tesla Model 3 Long Range", 75, 16.5, 27, 250),
  a("modely", "Tesla Model Y Long Range", 75, 18.5, 27, 250),
  a("eup", "VW e-up! 32 kWh (mit CCS)", 32.3, 16, 48, 40),
  a("id3", "VW ID.3 58 kWh", 58, 18.5, 34, 124, VW),
  a("id4", "VW ID.4 / ID.5 77 kWh", 77, 20.5, 29, 175, VW),
  a("id7", "VW ID.7 Pro", 77, 18.5, 28, 175, VW),
  a("anderes", "Anderes Elektroauto", 60, 19, 35, 100),
];
