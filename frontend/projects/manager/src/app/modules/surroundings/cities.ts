import type { Coordinates, Language } from '../../core/modules/module-api';

export interface City extends Coordinates {
  readonly name: Readonly<Record<Language, string>>;
}

/**
 * Larger cities, to say where a position is before the box has any map. By name, in English where
 * it differs, latitude and longitude. From Natural Earth, which is in the public domain.
 */
const LIST = `
Aarau,47.39,8.03;Altdorf,46.88,8.64;Appenzell,47.33,9.42;Augsburg,48.35,10.90;Basel,47.58,7.59
Bellinzona,46.20,9.02;Berlin,52.52,13.40;Bern,46.92,7.47;Biel/Bienne,47.17,7.25
Bielefeld,52.03,8.53;Bonn,50.72,7.08;Braunschweig=Brunswick,52.25,10.50;Bregenz,47.52,9.77
Bremen,53.08,8.80;Bremerhaven,53.55,8.58;Chemnitz,50.83,12.92;Chur,46.85,9.50;Coburg,50.27,10.97
Cottbus,51.77,14.33;Delsberg=Delémont,47.37,7.34;Dortmund,51.53,7.45;Dresden,51.05,13.75
Duisburg,51.43,6.75;Düsseldorf,51.22,6.78;Eisenstadt,47.83,16.53;Emden,53.37,7.22
Erfurt,50.97,11.03;Essen,51.45,7.02;Flensburg,54.78,9.43;Frankfurt,50.10,8.68;Frauenfeld,47.55,8.90
Freiburg im Breisgau,48.00,7.87;Freiburg im Üechtland=Fribourg,46.80,7.15;Fürth,49.47,11.00
Genf=Geneva,46.21,6.14;Gera,50.87,12.07;Gießen,50.58,8.65;Glarus,47.05,9.07;Graz,47.08,15.41
Göttingen,51.52,9.92;Hamburg,53.55,10.00;Hannover=Hanover,52.37,9.72;Heidelberg,49.42,8.70
Herisau,47.38,9.28;Hof,50.32,11.92;Ingolstadt,48.77,11.45;Innsbruck,47.28,11.41;Jena,50.93,11.58
Karlsruhe,49.00,8.40;Kassel,51.30,9.50;Kiel,54.33,10.13
Klagenfurt am Wörthersee=Klagenfurt,46.62,14.31;Koblenz,50.35,7.60;Köln=Cologne,50.93,6.95
Lausanne,46.53,6.65;Leipzig,51.34,12.41;Liestal,47.48,7.74;Linz,48.32,14.29;Lugano,46.00,8.97
Luzern=Lucerne,47.05,8.28;Lübeck,53.87,10.67;Magdeburg,52.13,11.62;Mainz,49.98,8.27
Mannheim,49.50,8.47;München=Munich,48.13,11.57;Münster,51.97,7.62;Neuenburg=Neuchâtel,47.00,6.92
Nürnberg=Nuremberg,49.45,11.08;Oldenburg,53.13,8.22;Osnabrück,52.28,8.05;Passau,48.58,13.44
Potsdam,52.40,13.07;Regensburg,49.02,12.12;Rosenheim,47.85,12.13;Rostock,54.07,12.15
Saarbrücken,49.25,6.97;Salzburg,47.81,13.04;Sarnen,46.90,8.24;Schaffhausen,47.71,8.63
Schwerin,53.63,11.42;Schwyz,47.02,8.65;Sitten=Sion,46.24,7.35;Solothurn,47.21,7.54
St. Gallen,47.42,9.36;Stans,46.95,8.38;Stralsund,54.30,13.10;Stuttgart,48.78,9.20;Ulm,48.40,10.00
Vaduz,47.13,9.52;Wien=Vienna,48.20,16.36;Wiener Neustadt,47.82,16.25;Wiesbaden,50.08,8.25
Wuppertal,51.25,7.17;Würzburg,49.80,9.95;Zug,47.18,8.49;Zürich,47.38,8.55
's-Hertogenbosch,51.68,5.32;A Coruña,43.33,-8.42;Aalborg,57.03,9.92;Aarhus,56.16,10.21
Aberdeen,57.15,-2.11;Abidjan,5.32,-4.02;Addis Abeba=Addis Ababa,9.04,38.70;Ahmedabad,23.03,72.58
Aix-en-Provence,43.52,5.45;Albacete,39.00,-1.87;Alexandria,31.20,29.95;Algeciras,36.13,-5.45
Algier=Algiers,36.77,3.05;Alicante,38.35,-0.48;Almería,36.83,-2.43;Amaravati,16.53,80.52
Amiens,49.90,2.30;Amsterdam,52.35,4.91;Ancona,43.60,13.50;Angers,47.48,-0.53;Ankara,39.93,32.86
Annecy,45.90,6.12;Antwerpen=Antwerp,51.22,4.41;Arad,46.17,21.32;Arnheim=Arnhem,51.99,5.92
Athen=Athens,37.99,23.73;Atlanta,33.74,-84.37;Badajoz,38.88,-6.97;Bagdad=Baghdad,33.34,44.39
Baia Mare,47.66,23.58;Bangkok,13.75,100.51;Banja Luka,44.78,17.18;Barcelona,41.39,2.18
Barchau=Bacău,46.58,26.92;Bari,41.11,16.87;Barletta,41.32,16.27;Belfast,54.59,-5.93
Belgrad=Belgrade,44.82,20.47;Belo Horizonte,-19.91,-43.92;Bengaluru,12.97,77.56;Bergamo,45.70,9.67
Bergen,60.39,5.32;Besançon,47.23,6.03;Biarritz,43.47,-1.56;Białystok,53.13,23.18;Bilbao,43.25,-2.93
Birmingham,52.48,-1.92;Blackpool,53.83,-3.05;Bogotá,4.60,-74.09;Bologna,44.50,11.34
Bordeaux,44.85,-0.60;Boston,42.33,-71.07;Botoschan=Botoșani,47.75,26.66;Bournemouth,50.73,-1.90
Bradford,53.79,-1.75;Braga,41.55,-8.42;Brasília,-15.78,-47.92;Bratislava,48.15,17.12
Brașov,45.65,25.61;Breslau=Wrocław,51.11,17.03;Brest,48.39,-4.50;Brighton,50.83,-0.17
Brindisi,40.64,17.93;Bristol,51.45,-2.58;Brügge=Bruges,51.22,3.23;Brünn=Brno,49.20,16.61
Brüssel=Brussels,50.84,4.33;Brăila,45.29,27.97;Budapest,47.50,19.08;Buenos Aires,-34.61,-58.43
Bukarest=Bucharest,44.44,26.10;Burgas,42.51,27.47;Burgos,42.35,-3.68;Busan,35.10,129.01
Buzau=Buzău,45.16,26.81;Bydgoszcz,53.12,18.01;Bytom,50.35,18.91;Bærum,59.91,11.35;Caen,49.18,-0.35
Cagliari,39.22,9.10;Cambridge,52.20,0.12;Cardiff,51.48,-3.17;Cartagena,37.60,-0.98
Casablanca,33.60,-7.62;Caserta,41.06,14.34;Castellón de la Plana=Castelló de la Plana,39.97,-0.05
Catania,37.50,15.08;Changchun,43.87,125.34;Charleroi,50.42,4.45;Chengdu,30.67,104.07
Chennai,13.09,80.28;Chicago,41.85,-87.64;Chittagong=Chattogram,22.33,91.80;Chongqing,29.57,106.59
Clermont-Ferrand,45.78,3.08;Coimbra,40.20,-8.42;Como,45.81,9.08;Cork,51.89,-8.47
Coventry,52.40,-1.50;Curitiba,-25.42,-49.32;Cádiz,36.52,-6.29;Córdoba,37.88,-4.77
Dalian,38.92,121.63;Dallas,32.77,-96.79;Danzig=Gdańsk,54.36,18.64;Daugavpils,55.88,26.51
Debrecen,47.53,21.63;Delhi,28.67,77.23;Den Haag=The Hague,52.08,4.27;Detroit,42.33,-83.05
Dhaka,23.73,90.41;Dijon,47.33,5.03;Dongguan,23.02,113.75
Donostia/San Sebastián=Donostia-San Sebastián,43.32,-1.98;Dschidda=Jeddah,21.52,39.22
Dublin,53.35,-6.26;Dundee,56.47,-3.00;Durrës,41.32,19.45;Edinburgh,55.95,-3.22;Eindhoven,51.43,5.50
Elbasan,41.12,20.08;Elbląg,54.15,19.40;Exeter,50.70,-3.53;Ferrara,44.85,11.61
Florenz=Florence,43.78,11.25;Foggia,41.46,15.56;Fokschan=Focșani,45.70,27.19
Fort-de-France,14.61,-61.08;Fortaleza,-3.75,-38.58;Funchal,32.65,-16.88;Galatz=Galați,45.46,28.05
Gdynia,54.52,18.53;Gent=Ghent,51.03,3.70;Genua=Genoa,44.41,8.93;Gijón,43.53,-5.67
Glasgow,55.86,-4.24;Gleiwitz=Gliwice,50.33,18.67;Granada,37.16,-3.59;Graudenz=Grudziądz,53.48,18.75
Grenoble,45.18,5.72;Groningen,53.22,6.58;Guadalajara,20.67,-103.33;Guangzhou,23.12,113.26
Guiyang,26.58,106.72;Győr,47.70,17.63;Göteborg=Gothenburg,57.71,11.98;Haarlem,52.38,4.63
Hangzhou,30.25,120.17;Hanoi,21.04,105.85;Harbin,45.75,126.65;Hechi,24.70,108.08
Helsinki,60.16,24.93;Heraklion,35.33,25.13;Hermannstadt=Sibiu,45.80,24.14
Ho-Chi-Minh-Stadt=Ho Chi Minh City,10.76,106.70;Hongkong=Hong Kong,22.31,114.18
Houston,29.74,-95.35;Howrah,22.58,88.32;Huelva,37.25,-6.93;Hyderabad,17.40,78.48;Iași,47.17,27.57
Ipswich,52.07,1.17;Irvine,33.68,-117.83;Istanbul,41.02,28.97;Jakarta,-6.17,106.83;Jaén,37.77,-3.80
Johannesburg,-26.17,28.03;Kabul,34.52,69.18;Kairo=Cairo,30.05,31.25;Kalkutta=Kolkata,22.57,88.37
Kano,12.00,8.52;Kanpur,26.46,80.32;Kaposvár,46.37,17.80;Kapstadt=Cape Town,-33.92,18.43
Karatschi=Karachi,24.87,66.99;Katowice,50.26,19.02;Kaunas,54.95,23.88;Kecskemét,46.90,19.70
Khartum=Khartoum,15.59,32.53;Kielce,50.89,20.66;Kingston upon Hull,53.75,-0.33;Kinshasa,-4.33,15.31
Klaipėda,55.72,21.12;Klausenburg=Cluj-Napoca,46.79,23.60;Konstanza=Constanța,44.20,28.61
Kopenhagen=Copenhagen,55.68,12.56;Koszalin,54.20,16.18;Košice,48.73,21.25;Kragujevac,44.02,20.92
Krajowa=Craiova,44.33,23.83;Krakau=Kraków,50.06,19.96;Lagos,6.45,3.39;Lahore,31.56,74.35
Larisa=Larissa,39.63,22.42;Las Palmas de Gran Canaria,28.10,-15.43;Le Havre,49.50,0.10
Le Mans,48.00,0.20;Lecce,40.36,18.15;Leeds,53.79,-1.55;Leeuwarden,53.25,5.78;Leicester,52.63,-1.13
León,42.58,-5.57;Liberec,50.80,15.08;Lille,50.65,3.08;Lima,-12.05,-77.05;Limassol,34.68,33.03
Limoges,45.83,1.25;Lissabon=Lisbon,38.72,-9.15;Liverpool,53.41,-2.96;Livorno,43.55,10.30
Ljubljana,46.06,14.51;Logroño,42.47,-2.43;London,51.50,-0.12;Los Angeles,34.05,-118.23
Luanda,-8.84,13.23;Lublin,51.25,22.57;Luton,51.88,-0.42;Luxemburg=Luxembourg,49.61,6.13
Lyon,45.77,4.83;Lüttich=Liège,50.63,5.58;Maastricht,50.85,5.68;Madrid,40.40,-3.69
Mailand=Milan,45.47,9.20;Malmö,55.60,13.02;Manchester,53.48,-2.25;Manila,14.61,120.98
Marbella,36.52,-4.88;Maribor,46.54,15.65;Marseille,43.29,5.37;Mataró,41.54,2.45
Medellín=Medellin,6.28,-75.58;Melbourne,-37.82,144.97;Melilla,35.30,-2.95;Melun,48.53,2.67
Messina,38.20,15.55;Metz,49.12,6.18;Mexiko-Stadt=Mexico City,19.44,-99.13;Miami,25.79,-80.23
Middlesbrough,54.58,-1.23;Miskolc,48.10,20.78;Modena,44.65,10.92;Monterrey,25.67,-100.33
Montpellier,43.61,3.87;Montreal,45.50,-73.59;Moskau=Moscow,55.75,37.61;Mostar,43.35,17.82
Mumbai,19.07,72.88;Murcia,37.98,-1.13;Málaga,36.72,-4.42;Mülhausen=Mulhouse,47.75,7.35
Nagoya,35.16,136.91;Nairobi,-1.28,36.81;Namur,50.47,4.87;Nancy,48.68,6.20;Nanjing,32.05,118.78
Nantes,47.21,-1.59;Neapel=Naples,40.84,14.24;Neu-Taipeh=New Taipei,25.01,121.47
Neumarkt am Mieresch=Târgu Mureș,46.56,24.56;Neusatz=Novi Sad,45.25,19.85
New York City,40.72,-74.00;Newcastle upon Tyne,54.99,-1.61;Nikosia=Nicosia,35.17,33.37
Nizza=Nice,43.72,7.26;Niš,43.33,21.90;Norwich,52.63,1.30;Nottingham,52.94,-1.17;Novara,45.45,8.62
Nyíregyháza,47.97,21.72;Nîmes,43.83,4.35;Odense,55.40,10.38;Olmütz=Olomouc,49.59,17.26
Olsztyn,53.77,20.49;Oppeln=Opole,50.68,17.93;Oradea,47.05,21.92;Orléans,47.90,1.90;Oslo,59.92,10.75
Ostrava,49.83,18.25;Oulu,65.00,25.47;Ourense,42.33,-7.87;Oviedo,43.35,-5.83;Oxford,51.75,-1.25
Palermo,38.13,13.35;Palma=Palma de Mallorca,39.57,2.65;Pamplona,42.82,-1.65
Panevėžys=Panevezys,55.74,24.37;Pardubice,50.04,15.76;Paris,48.86,2.35;Parma,44.81,10.32
Patras,38.23,21.73;Peking=Beijing,39.90,116.39;Perpignan,42.70,2.90;Perugia,43.11,12.39
Pescara,42.46,14.22;Peterborough,52.57,-0.25;Philadelphia,39.95,-75.18;Phoenix,33.45,-112.07
Piatra Neamț,46.94,26.38;Pilsen=Plzeň,49.74,13.36;Piräus=Piraeus,37.95,23.70;Pisa,43.72,10.40
Pitești,44.86,24.88;Pjöngjang=Pyongyang,39.02,125.75;Plewen=Pleven,43.42,24.61;Ploiești,44.95,26.04
Plowdiw=Plovdiv,42.15,24.75;Plymouth,50.39,-4.16;Podgorica,42.47,19.27;Pointe-à-Pitre,16.24,-61.53
Porto,41.15,-8.62;Porto Alegre,-30.05,-51.20;Portsmouth,50.80,-1.08;Posen=Poznań,52.41,16.90
Prag=Prague,50.09,14.42;Prijedor,44.98,16.70;Pune,18.52,73.85;Pécs,46.08,18.22
Rangun=Yangon,16.79,96.16;Ravenna,44.42,12.22;Reading,51.47,-0.98;Recife,-8.06,-34.91
Reggio Calabria,38.11,15.64;Reims,49.25,4.03;Rennes,48.10,-1.67;Reykjavík,64.14,-21.94
Riad=Riyadh,24.63,46.72;Riga,56.95,24.10;Rijeka,45.33,14.45;Rio de Janeiro,-22.91,-43.21
Rom=Rome,41.90,12.48;Rotterdam,51.92,4.48;Rouen,49.43,1.08;Russe=Ruse,43.85,25.97
Rzeszów,50.03,22.00;Râmnicu Vâlcea,45.11,24.38;Saint-Denis,-20.88,55.45;Saint-Étienne,45.43,4.38
Salamanca,40.97,-5.67;Salerno,40.68,14.77;Salvador da Bahía=Salvador,-12.97,-38.48
San Francisco,37.78,-122.40;Sankt Petersburg=Saint Petersburg,59.94,30.31
Santa Cruz de Tenerife,28.47,-16.25;Santander,43.38,-3.80;Santiago de Chile=Santiago,-33.44,-70.65
Saragossa=Zaragoza,41.65,-0.89;Sarajevo,43.85,18.38;Sassari,40.73,8.57
Sathmar=Satu Mare,47.79,22.89;Seattle,47.60,-122.32;Seoul,37.57,127.00;Setúbal,38.53,-8.90
Sevilla=Seville,37.41,-5.98;Shanghai,31.22,121.43;Sheffield,53.37,-1.50;Shenyang,41.81,123.45
Shenzhen,22.55,114.06;Shkodra=Shkodër,42.07,19.52;Singapur=Singapore,1.29,103.85;Skopje,42.00,21.43
Sofia,42.69,23.31;Southampton,50.90,-1.40;Southend-on-Sea,51.55,0.72;Split,43.52,16.47
Stara Sagora=Stara Zagora,42.42,25.62;Stavanger,58.97,5.68;Stettin=Szczecin,53.42,14.53
Stockholm,59.32,18.07;Stoke-on-Trent,53.00,-2.18;Straßburg=Strasbourg,48.58,7.75
Subotica,46.07,19.68;Suczawa=Suceava,47.64,26.26;Sunderland,54.90,-1.38;Surat,21.20,72.84
Swansea,51.63,-3.95;Sydney,-33.87,151.21;Syrakus=Syracuse,37.07,15.29;Szeged,46.25,20.15
Szolnok,47.19,20.18;Szombathely,47.23,16.63;Székesfehérvár,47.19,18.41;São Paulo,-23.56,-46.63
Taipeh=Taipei,25.04,121.57;Tallinn,59.43,24.73;Tampere,61.50,23.75;Tarent=Taranto,40.51,17.23
Tarragona,41.12,1.25;Tartu,58.38,26.71;Teheran=Tehran,35.67,51.42
Tel Aviv-Jaffa=Tel Aviv,32.08,34.77;Tetovo,42.01,20.97;Thessaloniki,40.70,22.88
Tianjin,39.08,117.20;Timisoara=Timișoara,45.76,21.22;Tirana,41.33,19.82;Tokio=Tokyo,35.69,139.75
Toronto,43.66,-79.39;Toulon,43.13,5.92;Toulouse,43.62,1.45;Tours,47.38,0.70;Treviso,45.67,12.24
Trient=Trento,46.08,11.12;Triest=Trieste,45.65,13.80;Trondheim,63.42,10.42;Turin,45.07,7.67
Turku,60.45,22.25;Turm Severin=Drobeta-Turnu Severin,44.65,22.67;Tuzla,44.55,18.68
Udine,46.07,13.24;Uppsala,59.86,17.64;Utrecht,52.10,5.12;Valencia,39.49,-0.40
Valladolid,41.65,-4.75;Valletta,35.90,14.51;Venedig=Venice,45.44,12.33;Verona,45.44,10.99
Vigo,42.22,-8.73;Vilnius,54.68,25.32;Vitoria-Gasteiz,42.85,-2.67;Volos,39.37,22.95
Västerås,59.61,16.56;Warna=Varna,43.22,27.90;Warschau=Warsaw,52.23,21.01;Washington,38.90,-77.01
Wuhan,30.58,114.27;Xi’an=Xi'an,34.28,108.89;Yokohama,35.43,139.60;York,53.95,-1.07
Zagreb,45.80,16.00;Zenica,44.22,17.92;Zhangzhou,24.52,117.67;Zibo,36.82,118.00
Zielona Góra,51.95,15.50;Zlín,49.23,17.65;Zwolle,52.52,6.10;Ürümqi,43.81,87.57;Čačak,43.89,20.33
Łódź,51.77,19.46;Ōsaka=Osaka,34.69,135.50;Šiauliai,55.94,23.33
`;

export const CITIES: readonly City[] = LIST.trim()
  .split(/[;\n]/)
  .map((line) => {
    const [names, lat, lon] = line.split(',') as [string, string, string];
    const [de, en = de] = names.split('=') as [string, string?];
    return { name: { de, en }, lat: Number(lat), lon: Number(lon) };
  });
