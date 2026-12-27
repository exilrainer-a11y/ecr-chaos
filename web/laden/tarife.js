// Ladetarife. Preise in Euro je kWh.
// Quellen: ADAC-Marktübersicht (Stand 15.12.2026), auto motor und sport (09.12.2026), Dr. Web (Electra).
//
// Preis-Schreibweise:  .54 = fest   [.54,.89] = Spanne   [.74,null] = "ab"   weglassen = unbekannt
// Regel: op = Betreiber-Schlüssel, ac, dc, hpc (hpc weglassen = wie dc), dcBis = bis wieviel kW "dc" gilt (Standard 50)
//        von/bis = Gültigkeit (JJJJ-MM-TT, einschließlich), start = Gebühr je Vorgang, block = [€/min, ab Minute] an DC
// Die erste passende, heute gültige Regel zählt. fremd = Preis bei allen anderen Betreibern (Roaming).

export const STAND = "2026-12-15";

// Betreibernamen aus dem Ladesäulenregister -> Schlüssel
export const BETREIBER = {
  enbw: ["EnBW", /^enbw mobility/i],
  tesla: ["Tesla", /^tesla /i],
  aral: ["Aral pulse", /^bp europa|aral/i],
  ionity: ["IONITY", /^ionity/i],
  shell: ["Shell Recharge", /^shell /i],
  ewe: ["EWE Go", /^ewe go/i],
  allego: ["Allego", /^allego/i],
  pfalzwerke: ["Pfalzwerke", /^pfalzwerke/i],
  lidl: ["Lidl", /^lidl/i],
  kaufland: ["Kaufland", /^kaufland/i],
  aldisued: ["ALDI SÜD", /^aldi s/i],
  aldinord: ["ALDI Nord", /^aldi nord/i],
  eon: ["E.ON Drive", /^e\.on drive/i],
  mer: ["Mer", /^mer germany/i],
  vattenfall: ["Vattenfall InCharge", /^vattenfall/i],
  teag: ["TEAG", /^teag/i],
  fastned: ["Fastned", /^fastned/i],
  mercedes: ["Mercedes-Benz Charging", /^mercedes-benz high-power/i],
  electra: ["Electra", /^electra /i],
  entega: ["Entega", /^entega/i],
  total: ["TotalEnergies", /^totalenergies/i],
  circlek: ["Circle K", /^circle k/i],
};
// Hier funktionieren fremde Ladekarten in der Regel nicht
export const OHNE_ROAMING = ["tesla", "lidl", "kaufland"];
// Parkplätze, die außerhalb der Marktzeiten oft gesperrt sind
export const MAERKTE = ["lidl", "kaufland", "aldisued", "aldinord"];

export const TARIFE = [
  { id: "adhoc", name: "Ohne Karte (Ad-hoc)", gruppe: "Ohne Vertrag", regeln: [
    { op: "aral", ac: .59, dc: .69, hpc: .79 },
    { op: "allego", ac: [.48, .60], dc: .66, hpc: .76, block: [.25, 45] },
    { op: "aldisued", ac: .29, dc: .44, hpc: .47, dcBis: 149 },
    { op: "ewe", ac: .84, dc: .84 },
    { op: "fastned", dc: .69 },
    { op: "ionity", dc: [.72, null] },
    { op: "vattenfall", ac: .47, dc: [.44, .49] } ] },
  { id: "lidl", name: "Lidl Plus", gruppe: "Supermarkt-Apps", hinweis: "Aktionspreis nur mit Lidl Pay", regeln: [
    { op: "lidl", ac: .29, dc: .27, bis: "2026-12-31" },
    { op: "lidl", ac: .29, dc: .44, hpc: .47, dcBis: 149 } ] },
  { id: "kaufland", name: "Kaufland App", gruppe: "Supermarkt-Apps", regeln: [
    { op: "kaufland", ac: .29, dc: .44, hpc: .47, dcBis: 149 } ] },
  { id: "tesla", name: "Tesla App", gruppe: "Supermarkt-Apps", hinweis: "Preis wechselt je Standort und Uhrzeit – deinen üblichen Preis unter „Preise“ eintragen", regeln: [
    { op: "tesla" } ] },

  { id: "enbw-s", name: "EnBW mobility+ S", gruppe: "EnBW", gebuehr: 0, fremd: { ac: [.54, .89], dc: [.54, .89] }, regeln: [{ op: "enbw", ac: .54, dc: .54, block: [.10, 240] }] },
  { id: "enbw-m", name: "EnBW mobility+ M", gruppe: "EnBW", gebuehr: 5.99, fremd: { ac: [.54, .89], dc: [.54, .89] }, regeln: [{ op: "enbw", ac: .44, dc: .44, block: [.10, 240] }] },
  { id: "enbw-l", name: "EnBW mobility+ L", gruppe: "EnBW", gebuehr: 11.99, fremd: { ac: [.54, .89], dc: [.54, .89] }, regeln: [{ op: "enbw", ac: .37, dc: .37, block: [.10, 240] }] },
  { id: "enbw-sv", name: "EnBW mobility+ S Vorteil", gruppe: "EnBW", gebuehr: 0, hinweis: "nur mit EnBW-Strom oder -Gas", fremd: { ac: [.54, .89], dc: [.54, .89] }, regeln: [{ op: "enbw", ac: .48, dc: .48, block: [.10, 240] }] },
  { id: "enbw-mv", name: "EnBW mobility+ M Vorteil", gruppe: "EnBW", gebuehr: 5.99, hinweis: "nur mit EnBW-Strom oder -Gas", fremd: { ac: [.54, .89], dc: [.54, .89] }, regeln: [{ op: "enbw", ac: .39, dc: .39, block: [.10, 240] }] },
  { id: "enbw-lv", name: "EnBW mobility+ L Vorteil", gruppe: "EnBW", gebuehr: 11.99, hinweis: "nur mit EnBW-Strom oder -Gas", fremd: { ac: [.54, .89], dc: [.54, .89] }, regeln: [{ op: "enbw", ac: .33, dc: .33, block: [.10, 240] }] },

  { id: "elli-base", name: "Elli / VW Base", gruppe: "Volkswagen (Elli)", gebuehr: 0, hinweis: "Preise wechseln je Säule, in der App nachsehen", regeln: [] },
  { id: "elli-enbw", name: "Elli EnBW Boost", gruppe: "Volkswagen (Elli)", gebuehr: 3.99, regeln: [{ op: "enbw", ac: .54, dc: .54, block: [.24, 45] }] },
  { id: "elli-ionity", name: "Elli IONITY Ultra", gruppe: "Volkswagen (Elli)", gebuehr: 11.99, regeln: [{ op: "ionity", dc: .42 }] },
  { id: "elli-premium", name: "Elli Premium", gruppe: "Volkswagen (Elli)", gebuehr: 17.99, hinweis: "0,55 € bei Elli-Partnern, sonst 0,69 € (DC)", fremd: { ac: [.52, .55], dc: [.55, .69], block: [.15, 90] }, regeln: [{ op: "ionity", dc: .48, block: [.15, 90] }] },

  { id: "ionity-go", name: "IONITY Go (App)", gruppe: "IONITY", gebuehr: 0, regeln: [{ op: "ionity", dc: [.68, null] }] },
  { id: "ionity-motion", name: "IONITY Motion", gruppe: "IONITY", gebuehr: 5.99, regeln: [{ op: "ionity", dc: [.51, null] }] },
  { id: "ionity-power", name: "IONITY Power", gruppe: "IONITY", gebuehr: 11.99, regeln: [{ op: "ionity", dc: [.41, null] }] },

  { id: "adac", name: "ADAC e-Charge", gruppe: "Weitere Karten", gebuehr: 0, hinweis: "nur für Mitglieder", fremd: { ac: .75, dc: .75, block: [.15, 45] }, regeln: [
    { op: "aral", ac: .55, dc: .55, bis: "2026-12-31" }, { op: "aral", ac: .52, dc: .52 } ] },
  { id: "aral-klassik", name: "Aral pulse Klassik", gruppe: "Weitere Karten", gebuehr: 0, fremd: { ac: .59, dc: .79, block: [.15, 45] }, regeln: [{ op: "aral", ac: .47, dc: .52, hpc: .62 }] },
  { id: "aral-extra", name: "Aral pulse Extra", gruppe: "Weitere Karten", gebuehr: 2.99, fremd: { ac: .59, dc: .79, block: [.15, 45] }, regeln: [{ op: "aral", ac: .41, dc: .46, hpc: .54 }] },
  { id: "allego-smart", name: "Allego Smart", gruppe: "Weitere Karten", gebuehr: 0, regeln: [{ op: "allego", ac: [.48, .60], dc: .59, block: [.25, 45] }] },
  { id: "allego-plus", name: "Allego Plus", gruppe: "Weitere Karten", gebuehr: 9.99, regeln: [{ op: "allego", ac: [.48, .60], dc: .39, block: [.25, 45] }] },
  { id: "electra-ess", name: "Electra+ Essential", gruppe: "Weitere Karten", gebuehr: 1.99, regeln: [{ op: "electra", dc: .44 }] },
  { id: "electra-smart", name: "Electra+ Smart", gruppe: "Weitere Karten", gebuehr: 4.99, regeln: [{ op: "electra", dc: .34 }] },
  { id: "eon-more", name: "E.ON Drive More", gruppe: "Weitere Karten", gebuehr: 4.99, regeln: [{ op: "eon", ac: .50, dc: .55 }] },
  { id: "entega", name: "Entega", gruppe: "Weitere Karten", gebuehr: 0, regeln: [{ op: "entega", ac: .49, dc: .52, hpc: .55 }] },
  { id: "ewe", name: "EWE Go", gruppe: "Weitere Karten", gebuehr: 0, hinweis: "Partnerpreis gilt nur an rund der Hälfte der fremden Säulen, vorher in der EWE-Go-App prüfen", fremd: { ac: .62, dc: .62, block: [.10, 240], teils: true }, regeln: [{ op: "ewe", ac: .52, dc: .52 }] },
  { id: "electroverse", name: "Octopus Electroverse Standard", gruppe: "Weitere Karten", gebuehr: 0, nurApp: true, hinweis: "gibt an jeder Säule den Preis des Betreibers weiter, deshalb nur in der App zu sehen", regeln: [] },
  { id: "fastned-gold", name: "Fastned Gold", gruppe: "Weitere Karten", gebuehr: 5.99, regeln: [{ op: "fastned", dc: .49 }] },
  { id: "maingau", name: "Maingau Autostrom", gruppe: "Weitere Karten", gebuehr: 0, hinweis: "drei Preisstufen je nach Betreiber", fremd: { ac: [.52, .82], dc: [.62, .82], block: [.10, 45] }, regeln: [] },
  { id: "maingau-v", name: "Maingau Vorteilspreis", gruppe: "Weitere Karten", gebuehr: 0, hinweis: "nur mit Maingau-Energievertrag", fremd: { ac: [.42, .82], dc: [.52, .82], block: [.10, 45] }, regeln: [] },
  { id: "shell", name: "Shell Recharge Basic", gruppe: "Weitere Karten", gebuehr: 0, hinweis: "zzgl. 0,35 € je Ladevorgang", fremd: { ac: [.54, null], dc: [.74, null] }, regeln: [{ op: "shell", ac: .52, dc: [.52, .62], start: .35, block: [.15, 60] }] },
  { id: "shell-edeal", name: "Shell Recharge e-Deal", gruppe: "Weitere Karten", gebuehr: 5.99, fremd: { ac: [.54, null], dc: [.74, null] }, regeln: [{ op: "shell", ac: .39, dc: [.39, .47], block: [.15, 60] }] },
];
