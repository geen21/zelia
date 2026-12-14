import { DEPARTMENTS } from './departments.js'

const REFERENCE_CITIES = {
  '01': 'Bourg-en-Bresse', '02': 'Laon, Saint-Quentin', '03': 'Moulins, Vichy', '04': 'Digne-les-Bains, Manosque',
  '05': 'Gap, Briançon', '06': 'Nice, Antibes', '07': 'Privas, Annonay', '08': 'Charleville-Mézières',
  '09': 'Foix, Pamiers', '10': 'Troyes', '11': 'Carcassonne, Narbonne', '12': 'Rodez, Millau',
  '13': 'Marseille, Aix-en-Provence', '14': 'Caen', '15': 'Aurillac', '16': 'Angoulême',
  '17': 'La Rochelle, Saintes', '18': 'Bourges', '19': 'Tulle, Brive-la-Gaillarde', '2A': 'Ajaccio',
  '2B': 'Bastia', '21': 'Dijon', '22': 'Saint-Brieuc, Lannion', '23': 'Guéret',
  '24': 'Périgueux, Bergerac', '25': 'Besançon, Montbéliard', '26': 'Valence, Montélimar', '27': 'Évreux',
  '28': 'Chartres, Dreux', '29': 'Quimper, Brest', '30': 'Nîmes, Alès', '31': 'Toulouse',
  '32': 'Auch', '33': 'Bordeaux, Mérignac', '34': 'Montpellier, Béziers', '35': 'Rennes, Saint-Malo',
  '36': 'Châteauroux', '37': 'Tours', '38': 'Grenoble, Vienne', '39': 'Lons-le-Saunier, Dole',
  '40': 'Mont-de-Marsan, Dax', '41': 'Blois', '42': 'Saint-Étienne, Roanne', '43': 'Le Puy-en-Velay',
  '44': 'Nantes, Saint-Nazaire', '45': 'Orléans, Montargis', '46': 'Cahors, Figeac', '47': 'Agen, Villeneuve-sur-Lot',
  '48': 'Mende', '49': 'Angers, Cholet', '50': 'Saint-Lô, Cherbourg-en-Cotentin', '51': 'Châlons-en-Champagne, Reims',
  '52': 'Chaumont, Saint-Dizier', '53': 'Laval', '54': 'Nancy, Lunéville', '55': 'Bar-le-Duc, Verdun',
  '56': 'Vannes, Lorient', '57': 'Metz, Thionville', '58': 'Nevers', '59': 'Lille, Dunkerque',
  '60': 'Beauvais, Compiègne', '61': 'Alençon, Flers', '62': 'Arras, Calais', '63': 'Clermont-Ferrand',
  '64': 'Pau, Bayonne', '65': 'Tarbes, Lourdes', '66': 'Perpignan', '67': 'Strasbourg, Haguenau',
  '68': 'Colmar, Mulhouse', '69': 'Lyon, Villefranche-sur-Saône', '70': 'Vesoul', '71': 'Mâcon, Chalon-sur-Saône',
  '72': 'Le Mans', '73': 'Chambéry, Albertville', '74': 'Annecy, Thonon-les-Bains', '75': 'Paris',
  '76': 'Rouen, Le Havre', '77': 'Melun, Meaux', '78': 'Versailles, Mantes-la-Jolie', '79': 'Niort, Bressuire',
  '80': 'Amiens, Abbeville', '81': 'Albi, Castres', '82': 'Montauban', '83': 'Toulon, Fréjus',
  '84': 'Avignon, Orange', '85': 'La Roche-sur-Yon, Les Sables-d’Olonne', '86': 'Poitiers, Châtellerault', '87': 'Limoges',
  '88': 'Épinal, Saint-Dié-des-Vosges', '89': 'Auxerre, Sens', '90': 'Belfort', '91': 'Évry-Courcouronnes, Massy',
  '92': 'Nanterre, Boulogne-Billancourt', '93': 'Bobigny, Saint-Denis', '94': 'Créteil, Vitry-sur-Seine', '95': 'Cergy, Argenteuil',
  '971': 'Basse-Terre, Les Abymes', '972': 'Fort-de-France, Le Lamentin', '973': 'Cayenne, Saint-Laurent-du-Maroni',
  '974': 'Saint-Denis, Saint-Pierre', '976': 'Mamoudzou'
}

export const STUDY_DEPARTMENT_ITEMS = DEPARTMENTS.map(([code, name]) => {
  const cities = REFERENCE_CITIES[code] || ''
  const displayCities = cities && cities.toLowerCase() !== name.toLowerCase() ? cities : ''
  return {
    code,
    name,
    cities: displayCities,
    referenceCities: cities || name,
    label: `Département ${code} (${cities || name})`
  }
})

export const STUDY_DEPARTMENT_OPTIONS = STUDY_DEPARTMENT_ITEMS.map(({ code, label }) => [code, label])

