'use strict'
;(() => {
  const terrainURL = '/2026recap/atlas.webp',
    earthURL = '/2026recap/earth.webp'
  const getCityBlob = async () => {
    const r = await fetch('/2026recap/places.bin')
    if (!r.ok) throw Error('No city data')
    return r.blob()
  }
  const gazetteer =
    'Mumbai,19.07,72.87;Delhi,28.61,77.21;Bengaluru,12.97,77.59;Hyderabad,17.39,78.49;Chennai,13.08,80.27;Kolkata,22.57,88.36;Pune,18.52,73.86;Ahmedabad,23.02,72.57;Jaipur,26.91,75.79;Jodhpur,26.24,73.02;Udaipur,24.58,73.71;Jaisalmer,26.92,70.91;Pushkar,26.49,74.55;Agra,27.18,78.01;Varanasi,25.32,82.97;Lucknow,26.85,80.95;Ayodhya,26.8,82.2;Amritsar,31.63,74.87;Chandigarh,30.73,76.78;Shimla,31.1,77.17;Manali,32.24,77.19;Kasol,32.01,77.31;Dharamshala,32.22,76.32;Keylong,32.57,77.03;Leh,34.15,77.58;Pangong,33.76,78.66;Nubra,34.68,77.57;Kaza,32.23,78.07;Srinagar,34.08,74.8;Gulmarg,34.05,74.38;Pahalgam,34.01,75.31;Jammu,32.73,74.86;Rishikesh,30.09,78.27;Haridwar,29.95,78.16;Dehradun,30.32,78.03;Kedarnath,30.73,79.07;Badrinath,30.74,79.49;Nainital,29.38,79.46;Goa,15.49,73.83;Gokarna,14.55,74.32;Hampi,15.34,76.46;Mysuru,12.3,76.64;Coorg,12.42,75.74;Chikmagalur,13.32,75.77;Mangaluru,12.91,74.86;Ooty,11.41,76.7;Kodaikanal,10.24,77.49;Madurai,9.93,78.12;Rameswaram,9.29,79.31;Kanyakumari,8.09,77.54;Pondicherry,11.94,79.81;Kochi,9.93,76.27;Munnar,10.09,77.06;Alleppey,9.5,76.34;Varkala,8.73,76.72;Trivandrum,8.52,76.94;Wayanad,11.69,76.13;Ratnagiri,16.99,73.3;Lonavala,18.75,73.41;Mahabaleshwar,17.92,73.66;Nashik,20,73.79;Aurangabad,19.88,75.34;Indore,22.72,75.86;Bhopal,23.26,77.41;Khajuraho,24.85,79.93;Raipur,21.25,81.63;Puri,19.81,85.83;Bhubaneswar,20.3,85.82;Visakhapatnam,17.69,83.22;Tirupati,13.63,79.42;Patna,25.59,85.14;Bodh Gaya,24.7,84.99;Ranchi,23.34,85.31;Darjeeling,27.04,88.26;Gangtok,27.33,88.61;Siliguri,26.73,88.4;Guwahati,26.14,91.74;Shillong,25.58,91.89;Cherrapunji,25.27,91.73;Dawki,25.18,92.02;Kaziranga,26.58,93.17;Tawang,27.59,91.86;Ziro,27.59,93.83;Kohima,25.67,94.11;Imphal,24.82,93.94;Port Blair,11.62,92.73;Havelock,12.03,92.99;Kutch,23.73,69.86;Rajkot,22.3,70.8;Dwarka,22.24,68.97;Somnath,20.89,70.4;Mount Abu,24.59,72.71;Ajmer,26.45,74.64;Kathmandu,27.72,85.32;Pokhara,28.21,83.99;Alibag,18.64,72.87;Panaji,15.49,73.83;Vagator,15.60,73.74;Palolem,15.01,74.02;Calangute,15.54,73.76;Agonda,15.04,73.99;Murudeshwar,14.09,74.49;Udupi,13.34,74.74;Dandeli,15.27,74.62;Belagavi,15.85,74.50;Hubballi,15.36,75.12;Badami,15.92,75.68;Sakleshpur,12.94,75.78;Madikeri,12.42,75.74;Coonoor,11.35,76.80;Coimbatore,11.02,76.96;Kozhikode,11.26,75.78;Thrissur,10.53,76.21;Thekkady,9.60,77.16;Kumarakom,9.62,76.43;Kovalam,8.40,76.98;Kollam,8.89,76.59;Kottayam,9.59,76.52;Kannur,11.87,75.37;Tiruchirappalli,10.79,78.70;Thanjavur,10.79,79.14;Mahabalipuram,12.62,80.19;Auroville,12.01,79.81;Salem,11.66,78.15;Yercaud,11.78,78.21;Vijayawada,16.51,80.65;Araku,18.33,82.88;Warangal,17.97,79.59;Nagpur,21.15,79.09;Kolhapur,16.70,74.24;Matheran,18.99,73.27;Shirdi,19.76,74.48;Panchgani,17.92,73.80;Surat,21.17,72.83;Vadodara,22.31,73.18;Daman,20.40,72.83;Diu,20.71,70.99;Bhuj,23.25,69.67;Gandhinagar,23.22,72.64;Gir,21.14,70.79;Bikaner,28.02,73.31;Chittorgarh,24.88,74.63;Ranthambore,26.02,76.5;Kota,25.18,75.86;Bundi,25.44,75.64;Gwalior,26.22,78.18;Ujjain,23.18,75.78;Jabalpur,23.18,79.99;Orchha,25.35,78.64;Pachmarhi,22.47,78.43;Mathura,27.49,77.67;Vrindavan,27.58,77.70;Noida,28.54,77.39;Gurugram,28.46,77.03;Prayagraj,25.44,81.85;Kanpur,26.45,80.33;Mussoorie,30.46,78.07;Auli,30.53,79.57;Chopta,30.49,79.20;Jim Corbett,29.53,78.77;Mukteshwar,29.47,79.65;Lansdowne,29.84,78.68;Almora,29.60,79.66;McLeod Ganj,32.24,76.32;Bir,32.04,76.73;Dalhousie,32.54,75.97;Khajjiar,32.55,76.06;Kullu,31.96,77.11;Jibhi,31.59,77.35;Kalpa,31.54,78.25;Chitkul,31.35,78.44;Sissu,32.48,77.12;Kargil,34.56,76.13;Sonamarg,34.30,75.29;Katra,32.99,74.93;Jalandhar,31.33,75.58;Ludhiana,30.90,75.85;Digha,21.63,87.51;Mandarmani,21.67,87.70;Kalimpong,27.06,88.47;Pelling,27.30,88.24;Lachung,27.69,88.74;Dooars,26.85,88.94;Konark,19.89,86.09;Cuttack,20.46,85.88;Jamshedpur,22.80,86.20;Gaya,24.79,85.00;Bodhgaya,24.70,84.99;Mawlynnong,25.20,91.91;Majuli,27.00,94.22;Dibrugarh,27.47,94.91;Aizawl,23.73,92.72;Agartala,23.83,91.29;Bomdila,27.26,92.42;Neil Island,11.83,93.04;Agatti,10.86,72.19;Kavaratti,10.56,72.64;Paro,27.43,89.41;Thimphu,27.47,89.64;Dhaka,23.81,90.41;Colombo,6.93,79.86;Kandy,7.29,80.63;Ella,6.87,81.05;Galle,6.03,80.22;Malé,4.18,73.51;Chitwan,27.53,84.45'
  const iconSet = {
    route:
      '<path d="M9 5h8.5a1 1 0 0 1 0 7h-11a1 1 0 0 0 0 7H15" />\n  <circle cx="18" cy="19" r="3" />\n  <circle cx="6" cy="5" r="3" />',
    clapperboard:
      '<path d="m12.296 3.464 3.02 3.956" />\n  <path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3z" />\n  <path d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />\n  <path d="m6.18 5.276 3.1 3.899" />',
    palette:
      '<path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z" />\n  <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />\n  <circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />\n  <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />\n  <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />',
    film: '<rect width="18" height="18" x="3" y="3" rx="2" />\n  <path d="M7 3v18" />\n  <path d="M3 7.5h4" />\n  <path d="M3 12h18" />\n  <path d="M3 16.5h4" />\n  <path d="M17 3v18" />\n  <path d="M17 7.5h4" />\n  <path d="M17 16.5h4" />',
    'arrow-up-right': '<path d="M7 7h10v10" />\n  <path d="M7 17 17 7" />',
    'arrow-right': '<path d="M5 12h14" />\n  <path d="m12 5 7 7-7 7" />',
    'arrow-left': '<path d="m12 19-7-7 7-7" />\n  <path d="M19 12H5" />',
    'arrow-down': '<path d="M12 5v14" />\n  <path d="m19 12-7 7-7-7" />',
    'arrow-up': '<path d="m5 12 7-7 7 7" />\n  <path d="M12 19V5" />',
    monitor:
      '<rect width="20" height="14" x="2" y="3" rx="2" />\n  <line x1="8" x2="16" y1="21" y2="21" />\n  <line x1="12" x2="12" y1="17" y2="21" />',
    play: '<path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z" />',
    pause:
      '<rect x="14" y="3" width="5" height="18" rx="1" />\n  <rect x="5" y="3" width="5" height="18" rx="1" />',
    plus: '<path d="M5 12h14" />\n  <path d="M12 5v14" />',
    x: '<path d="M18 6 6 18" />\n  <path d="m6 6 12 12" />',
    plane:
      '<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2" />',
    'car-front':
      '<path d="m21 8-2 2-1.5-3.7A2 2 0 0 0 15.646 5H8.4a2 2 0 0 0-1.903 1.257L5 10 3 8" />\n  <path d="M7 14h.01" />\n  <path d="M17 14h.01" />\n  <rect width="18" height="8" x="3" y="10" rx="2" />\n  <path d="M5 18v2" />\n  <path d="M19 18v2" />',
    'train-front':
      '<path d="M8 3.1V7a4 4 0 0 0 8 0V3.1" />\n  <path d="m9 15-1-1" />\n  <path d="m15 15 1-1" />\n  <path d="M9 19c-2.8 0-5-2.2-5-5v-4a8 8 0 0 1 16 0v4c0 2.8-2.2 5-5 5Z" />\n  <path d="m8 19-2 3" />\n  <path d="m16 19 2 3" />',
    motorbike:
      '<path d="m18 14-1-3" />\n  <path d="m3 9 6 2a2 2 0 0 1 2-2h2a2 2 0 0 1 1.99 1.81" />\n  <path d="M8 17h3a1 1 0 0 0 1-1 6 6 0 0 1 6-6 1 1 0 0 0 1-1v-.75A5 5 0 0 0 17 5" />\n  <circle cx="19" cy="17" r="3" />\n  <circle cx="5" cy="17" r="3" />',
    shuffle:
      '<path d="m18 14 4 4-4 4" />\n  <path d="m18 2 4 4-4 4" />\n  <path d="M2 18h1.973a4 4 0 0 0 3.3-1.7l5.454-8.6a4 4 0 0 1 3.3-1.7H22" />\n  <path d="M2 6h1.972a4 4 0 0 1 3.6 2.2" />\n  <path d="M22 18h-6.041a4 4 0 0 1-3.3-1.8l-.359-.45" />',
    video:
      '<path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5" />\n  <rect x="2" y="6" width="14" height="12" rx="2" />',
    camera:
      '<path d="M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z" />\n  <circle cx="12" cy="13" r="3" />',
    'map-pin':
      '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" />\n  <circle cx="12" cy="10" r="3" />',
    check: '<path d="M20 6 9 17l-5-5" />',
    'chevron-right': '<path d="m9 18 6-6-6-6" />',
    'chevron-down': '<path d="m6 9 6 6 6-6" />',
    download:
      '<path d="M12 15V3" />\n  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />\n  <path d="m7 10 5 5 5-5" />',
    'book-open':
      '<path d="M12 5v16" />\n  <path d="M20.001 19A2 2 0 0 0 22 17V5a2 2 0 0 0-1.999-2L16 3.002A5 5 0 0 0 12 5a5 5 0 0 0-4-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 1.999 2H8a5 5 0 0 1 4 2 5 5 0 0 1 4-2z" />',
    'circle-help':
      '<circle cx="12" cy="12" r="10" />\n  <path d="M9 9.5a3 2.5 0 0 1 6 0c0 2-2 2-3 3.5" />\n  <path d="M12 17h.01" />',
    'rotate-ccw': '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />\n  <path d="M3 3v5h5" />',
    'lock-keyhole':
      '<circle cx="12" cy="16" r="1" />\n  <rect x="3" y="10" width="18" height="12" rx="2" />\n  <path d="M7 10V7a5 5 0 0 1 10 0v3" />',
    'shield-check':
      '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />\n  <path d="m9 12 2 2 4-4" />',
    'image-plus':
      '<path d="M16 5h6" />\n  <path d="M19 2v6" />\n  <path d="M21 11.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7.5" />\n  <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />\n  <circle cx="9" cy="9" r="2" />',
    'trash-2':
      '<path d="M10 11v6" />\n  <path d="M14 11v6" />\n  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />\n  <path d="M3 6h18" />\n  <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />',
    copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2" />\n  <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />',
    'clipboard-paste':
      '<path d="M12 14h8" />\n  <path d="M16 4h2a2 2 0 0 1 2 2v2.37" />\n  <path d="m17 17 3-3-3-3" />\n  <path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-.37" />\n  <rect x="8" y="2" width="8" height="4" rx="1" />',
    'move-up': '<path d="m8 6 4-4 4 4" />\n  <path d="M12 2v20" />',
    'move-down': '<path d="m8 18 4 4 4-4" />\n  <path d="M12 2v20" />',
    'maximize-2':
      '<path d="M15 3h6v6" />\n  <path d="m21 3-7 7" />\n  <path d="m3 21 7-7" />\n  <path d="M9 21H3v-6" />',
    'minimize-2':
      '<path d="m14 10 7-7" />\n  <path d="M20 10h-6V4" />\n  <path d="m3 21 7-7" />\n  <path d="M4 14h6v6" />',
    'square-pen':
      '<path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />\n  <path d="M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z" />',
    sparkles:
      '<path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z" />\n  <path d="M20 2v4" />\n  <path d="M22 4h-4" />\n  <circle cx="4" cy="20" r="2" />',
    'check-check': '<path d="M18 6 7 17l-5-5" />\n  <path d="m22 10-7.5 7.5L13 16" />',
    ticket:
      '<path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />\n  <path d="M13 5v2" />\n  <path d="M13 17v2" />\n  <path d="M13 11v2" />',
    'file-text':
      '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" />\n  <path d="M14 2v5a1 1 0 0 0 1 1h5" />\n  <path d="M10 9H8" />\n  <path d="M16 13H8" />\n  <path d="M16 17H8" />',
    'wand-sparkles':
      '<path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72" />\n  <path d="m14 7 3 3" />\n  <path d="M5 6v4" />\n  <path d="M19 14v4" />\n  <path d="M10 2v2" />\n  <path d="M7 8H3" />\n  <path d="M21 16h-4" />\n  <path d="M11 3H9" />',
    'circle-play':
      '<path d="M9 9.003a1 1 0 0 1 1.517-.859l4.997 2.997a1 1 0 0 1 0 1.718l-4.997 2.997A1 1 0 0 1 9 14.996z" />\n  <circle cx="12" cy="12" r="10" />',
    map: '<path d="M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z" />\n  <path d="M15 5.764v15" />\n  <path d="M9 3.236v15" />',
    globe:
      '<circle cx="12" cy="12" r="10" />\n  <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" />\n  <path d="M2 12h20" />',
    upload:
      '<path d="M12 3v12" />\n  <path d="m17 8-5-5-5 5" />\n  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />',
    images:
      '<path d="m22 11-1.296-1.296a2.4 2.4 0 0 0-3.408 0L11 16" />\n  <path d="M4 8a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2" />\n  <circle cx="13" cy="7" r="1" fill="currentColor" />\n  <rect x="8" y="2" width="14" height="14" rx="2" />',
    'grip-vertical':
      '<circle cx="9" cy="12" r="1" />\n  <circle cx="9" cy="5" r="1" />\n  <circle cx="9" cy="19" r="1" />\n  <circle cx="15" cy="12" r="1" />\n  <circle cx="15" cy="5" r="1" />\n  <circle cx="15" cy="19" r="1" />',
    pencil:
      '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" />\n  <path d="m15 5 4 4" />',
    mail: '<path d="m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7" />\n  <rect x="2" y="4" width="20" height="16" rx="2" />',
    'loader-circle': '<path d="M21 12a9 9 0 1 1-6.219-8.56" />',
    'share-2':
      '<circle cx="18" cy="5" r="3" />\n  <circle cx="6" cy="12" r="3" />\n  <circle cx="18" cy="19" r="3" />\n  <line x1="8.59" x2="15.42" y1="13.51" y2="17.49" />\n  <line x1="15.41" x2="8.59" y1="6.51" y2="10.49" />',
    eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />\n  <circle cx="12" cy="12" r="3" />',
    'list-restart':
      '<path d="M21 5H3" />\n  <path d="M7 12H3" />\n  <path d="M7 19H3" />\n  <path d="M12 18a5 5 0 0 0 9-3 4.5 4.5 0 0 0-4.5-4.5c-1.33 0-2.54.54-3.41 1.41L11 14" />\n  <path d="M11 10v4h4" />',
    'calendar-days':
      '<path d="M8 2v3" />\n  <path d="M16 2v3" />\n  <rect x="3" y="3" width="18" height="18" rx="2" />\n  <path d="M3 9h18" />\n  <path d="M8 13h.01" />\n  <path d="M12 13h.01" />\n  <path d="M16 13h.01" />\n  <path d="M8 17h.01" />\n  <path d="M12 17h.01" />\n  <path d="M16 17h.01" />',
    info: '<circle cx="12" cy="12" r="10" />\n  <path d="M12 16v-4" />\n  <path d="M12 8h.01" />',
    'circle-alert':
      '<circle cx="12" cy="12" r="10" />\n  <line x1="12" x2="12" y1="8" y2="12" />\n  <line x1="12" x2="12.01" y1="16" y2="16" />',
    'undo-2':
      '<path d="M9 14 4 9l5-5" />\n  <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11" />',
    'circle-check': '<circle cx="12" cy="12" r="10" />\n  <path d="m16 9-5.5 5.5L8 12" />',
    image:
      '<rect width="18" height="18" x="3" y="3" rx="2" ry="2" />\n  <circle cx="9" cy="9" r="2" />\n  <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />',
    mountain:
      '<path d="M9.895 2.553a1 1 0 0 0-1.777-.021l-.061.135-6 17A1 1 0 0 0 3 21h18a1 1 0 0 0 .942-1.336l-5-14a1 1 0 0 0-1.717-.296l-1.208 1.993a1 1 0 0 1-1.752-.067z" />',
    compass:
      '<circle cx="12" cy="12" r="10" />\n  <path d="m16.24 7.76-1.804 5.411a2 2 0 0 1-1.265 1.265L7.76 16.24l1.804-5.411a2 2 0 0 1 1.265-1.265z" />',
    'locate-fixed':
      '<line x1="2" x2="5" y1="12" y2="12" />\n  <line x1="19" x2="22" y1="12" y2="12" />\n  <line x1="12" x2="12" y1="2" y2="5" />\n  <line x1="12" x2="12" y1="19" y2="22" />\n  <circle cx="12" cy="12" r="7" />\n  <circle cx="12" cy="12" r="3" />',
    flag: '<path d="M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528" />',
    'plus-circle': '<circle cx="12" cy="12" r="10" />\n  <path d="M8 12h8" />\n  <path d="M12 8v8" />',
    'switch-camera':
      '<path d="M11 19H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5" />\n  <path d="M13 5h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-5" />\n  <circle cx="12" cy="12" r="3" />\n  <path d="m18 22-3-3 3-3" />\n  <path d="m6 2 3 3-3 3" />',
    'repeat-2':
      '<path d="m2 9 3-3 3 3" />\n  <path d="M13 18H7a2 2 0 0 1-2-2V6" />\n  <path d="m22 15-3 3-3-3" />\n  <path d="M11 6h6a2 2 0 0 1 2 2v10" />',
    'refresh-ccw':
      '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />\n  <path d="M3 3v5h5" />\n  <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />\n  <path d="M16 16h5v5" />',
    'link-2':
      '<path d="M9 17H7A5 5 0 0 1 7 7h2" />\n  <path d="M15 7h2a5 5 0 1 1 0 10h-2" />\n  <line x1="8" x2="16" y1="12" y2="12" />',
    'settings-2':
      '<path d="M14 17H5" />\n  <path d="M19 7h-9" />\n  <circle cx="17" cy="17" r="3" />\n  <circle cx="7" cy="7" r="3" />',
  }
  // Adapted from My 2026 Map Maker. All coordinates are [longitude, latitude].
  // This version bakes the Terrarium tile mosaic at build time, then projects a
  // real height mesh and the route overlays through the same camera at runtime.
  const $ = (id) => document.getElementById(id),
    W = 1080,
    H = 1920,
    TW = 4352,
    TH = 4608,
    Z = 7,
    X0 = 85,
    Y0 = 47
  const clamp = (t) => Math.max(0, Math.min(1, t)),
    mix = (a, b, t) => a + (b - a) * t,
    ease = (t) => clamp(t) ** 2 * (3 - 2 * clamp(t)),
    out = (t) => 1 - (1 - clamp(t)) ** 3
  const merc = (lon, lat) => {
    const n = 2 ** Z,
      r = (lat * Math.PI) / 180
    return [
      (((lon + 180) / 360) * n - X0) * 256,
      (((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n - Y0) * 256,
    ]
  }
  const hav = (a, b) => {
    const r = Math.PI / 180,
      d =
        Math.sin(((b[1] - a[1]) * r) / 2) ** 2 +
        Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(((b[0] - a[0]) * r) / 2) ** 2
    return 12742 * Math.asin(Math.sqrt(Math.min(1, d)))
  }
  const fmt = (n) => Math.round(n).toLocaleString('en-IN'),
    pad = (n) => String(n).padStart(2, '0')
  const PLACES = gazetteer.split(';').map((s) => {
    const [n, a, b] = s.split(',')
    return { n, ll: [+b, +a], p: merc(+b, +a) }
  })
  const norm = (s) =>
    s
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\p{L}\p{N}]/gu, '')
  const byName = new Map(PLACES.map((p) => [norm(p.n), p]))
  const aliases = {
    bangalore: 'Bengaluru',
    bombay: 'Mumbai',
    newdelhi: 'Delhi',
    gurgaon: 'Gurugram',
    kolkata: 'Kolkata',
    calcutta: 'Kolkata',
    madras: 'Chennai',
    pondy: 'Pondicherry',
    puducherry: 'Pondicherry',
    cochin: 'Kochi',
    vizag: 'Visakhapatnam',
    mysore: 'Mysuru',
    mangalore: 'Mangaluru',
    manali: 'Manali',
    ladakh: 'Leh',
    lehLadakh: 'Leh',
    mcleodganj: 'McLeod Ganj',
    ootacamund: 'Ooty',
    kashi: 'Varanasi',
    banaras: 'Varanasi',
    benaras: 'Varanasi',
    alleppuzha: 'Alleppey',
    alappuzha: 'Alleppey',
    thiruvananthapuram: 'Trivandrum',
    spiti: 'Kaza',
    havelockisland: 'Havelock',
    pangonglake: 'Pangong',
    bengaluru: 'Bengaluru',
    rannofkutch: 'Kutch',
    hyderabad: 'Hyderabad',
    mumbai: 'Mumbai',
    nubravalley: 'Nubra',
    trichy: 'Tiruchirappalli',
    andaman: 'Port Blair',
    swarajdweep: 'Havelock',
    srivijayapuram: 'Port Blair',
    maldives: 'Malé',
    srilanka: 'Colombo',
    del: 'Delhi',
    bom: 'Mumbai',
    blr: 'Bengaluru',
    hyd: 'Hyderabad',
    ccu: 'Kolkata',
    maa: 'Chennai',
  }
  for (const [key, val] of Object.entries(aliases)) byName.set(norm(key), byName.get(norm(val)))
  const findPlace = (s) => byName.get(norm(s))
  const atlas = new Image(),
    heights = new Uint8Array(544 * 576)
  atlas.src = terrainURL
  function elevation(x, y) {
    let u = Math.max(0, Math.min(542.99, x / 8 - 0.5)),
      v = Math.max(0, Math.min(574.99, y / 8 - 0.5)),
      i = (v | 0) * 544 + (u | 0)
    return (
      (mix(mix(heights[i], heights[i + 1], u % 1), mix(heights[i + 544], heights[i + 545], u % 1), v % 1) /
        255) *
      58
    )
  }
  const ground = document.createElement('canvas')
  let gpu
  function initTerrain() {
    const gl = ground.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true })
    if (!gl || gl.getParameter(gl.MAX_TEXTURE_SIZE) < Math.max(atlas.width, atlas.height)) return
    function shader(type, src) {
      const s = gl.createShader(type)
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s))
      return s
    }
    const prog = gl.createProgram()
    gl.attachShader(
      prog,
      shader(
        gl.VERTEX_SHADER,
        `#version 300 es
 in vec3 pos;
 uniform vec3 focus;
 uniform vec4 rot;
 uniform float lift;
 out vec2 uv;
 void main(){
  vec2 d=pos.xy-focus.xy;
  float x=dot(d,vec2(rot.x,-rot.y));
  float y=dot(d,rot.yx);
  float h=(pos.z-focus.z)*lift;
  float q=1.-(y*rot.w+h*rot.z)/4400.;
  float z=-(y*rot.w+h*rot.z)/8000.;
  gl_Position=vec4(x/540.,-(y*rot.z-h*rot.w)/960.,z,q);
  uv=pos.xy/vec2(4352.,4608.);
 }`
          .replace('vec2 d=pos.xy-focus.xy;', 'vec2 d=(pos.xy-focus.xy)*zoom;')
          .replace('uniform float lift;', 'uniform float lift; uniform float zoom;'),
      ),
    )
    gl.attachShader(
      prog,
      shader(
        gl.FRAGMENT_SHADER,
        `#version 300 es
 precision highp float;
 uniform sampler2D earth;
 uniform int look;
 in vec2 uv;
 out vec4 pixel;
 void main(){
   vec3 c=texture(earth,uv).rgb;
   float l=dot(c,vec3(.27,.62,.11));
   float sea=smoothstep(.01,.13,c.b-c.r);
   if(look==0){c=mix(vec3(l),c,1.24)*vec3(.96,1.,1.04);c=pow(max(c,vec3(.0)),vec3(1.13));}
   if(look==1){c=mix(vec3(.018,.05,.105), vec3(.41,.64,.79), l*l*.95);c=mix(c,vec3(.018,.057,.13)+vec3(.01,.1,.13)*l,sea);}
   if(look==2){c=mix(vec3(.45,.38,.25),vec3(1.,.96,.83),.25+.86*l);c=mix(c,vec3(.38,.68,.75)+.31*l,sea);}
   if(look>2)c=vec3(mix(l, .10+l*.23, sea));
   float edge=min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y));
   c=mix(look==2?vec3(.97,.91,.78):vec3(.015,.052,.087),c,smoothstep(.0,.112,edge));
   pixel=vec4(c,1.);
 }`,
      ),
    )
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(prog))
    gl.useProgram(prog)
    const put = (target, data) => {
      gl.bindBuffer(target, gl.createBuffer())
      gl.bufferData(target, data, gl.STATIC_DRAW)
    }
    // One vertex every eight Mercator pixels. Positions match the height lookup.
    const pts = [],
      ind = [],
      cols = 544,
      rows = 576
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        let n = j * cols + i
        pts.push(i * 8 + 4, j * 8 + 4, (heights[n] * 58) / 255)
        if (j && i) ind.push(n - cols - 1, n - cols, n, n - cols - 1, n, n - 1)
      }
    put(gl.ARRAY_BUFFER, new Float32Array(pts))
    put(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(ind))
    const loc = gl.getAttribLocation(prog, 'pos')
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, atlas)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.enable(gl.DEPTH_TEST)
    const uni = (k) => gl.getUniformLocation(prog, k),
      focus = uni('focus'),
      zoom = uni('zoom'),
      rot = uni('rot'),
      lift = uni('lift'),
      look = uni('look')
    ground.addEventListener('webglcontextlost', () => {
      gpu = null
    })
    gpu = (v, w, h, style) => {
      if (ground.width !== w || ground.height !== h) {
        ground.width = w
        ground.height = h
        gl.viewport(0, 0, w, h)
      }
      if (style === 2) gl.clearColor(0.97, 0.91, 0.78, 1)
      else gl.clearColor(0.015, 0.052, 0.087, 1)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.uniform3f(focus, v.x, v.y, v.h)
      gl.uniform1f(zoom, v.s)
      gl.uniform4f(rot, v.c, v.r, v.a, v.b)
      gl.uniform1f(lift, v.lift)
      gl.uniform1i(look, style)
      // Restrict work to the rows near the camera on long close-ups.
      const radius = 1950 / v.s + 130,
        start = Math.max(0, Math.floor((v.y - radius) / 8) - 1),
        end = Math.min(rows - 1, Math.ceil((v.y + radius) / 8) + 1)
      gl.drawElements(gl.TRIANGLES, (end - start) * (cols - 1) * 6, gl.UNSIGNED_INT, start * (cols - 1) * 24)
    }
  }
  function terrain(g, cam, look) {
    const [x, y, s, yaw, pitch] = cam,
      c = Math.cos(yaw),
      r = Math.sin(yaw),
      a = Math.cos(pitch),
      b = Math.sin(pitch),
      h = elevation(x, y),
      lift = Math.min(2.2, s)
    if (gpu) {
      gpu({ x, y, s, c, r, a, b, h, lift }, g.canvas.width, g.canvas.height, look)
      g.drawImage(ground, 0, 0, W, H)
    } else {
      g.save()
      g.fillStyle = look === 2 ? '#f4e8c9' : '#04101a'
      g.fillRect(0, 0, W, H)
      g.translate(540, 960)
      g.scale(s, s * a)
      g.rotate(yaw)
      g.filter =
        [
          'none',
          'grayscale(.9) sepia(.8) hue-rotate(160deg) brightness(.48)',
          'grayscale(.5) sepia(.8) brightness(1.3)',
        ][look] || 'grayscale(1)'
      g.drawImage(atlas, -x, -y, TW, TH)
      g.restore()
    }
    return (p, alt = 0) => {
      const dx = (p[0] - x) * s,
        dy = (p[1] - y) * s,
        u = c * dx - r * dy,
        v = r * dx + c * dy
      const z = (gpu ? (elevation(...p) - h) * lift : 0) + alt * s
      const q = gpu ? Math.max(0.3, 1 - (v * b + z * a) / 4400) : 1
      return [540 + u / q, 960 + (v * a - z * b) / q]
    }
  }

  // GeoNames cities1000, simplified and compressed for an on-device gazetteer.
  // Same-name candidates stay separate until the traveller confirms a region.
  let cityIndex = new Map(),
    regions = [],
    catalogue = [],
    catalogueReady = false,
    cityCount = 0
  const chosenPlaces = new Map()
  const worldImage = new Image()
  worldImage.src = earthURL
  const preferred = {
    dubai: 'AE',
    london: 'GB',
    paris: 'FR',
    tokyo: 'JP',
    berlin: 'DE',
    sydney: 'AU',
    newyorkcity: 'US',
    rome: 'IT',
    venice: 'IT',
    madrid: 'ES',
    barcelona: 'ES',
    bangkok: 'TH',
    singapore: 'SG',
    athens: 'GR',
    sanfrancisco: 'US',
    istanbul: 'TR',
    melbourne: 'AU',
    phuket: 'TH',
    amsterdam: 'NL',
    toronto: 'CA',
    lisbon: 'PT',
    miami: 'US',
    vancouver: 'CA',
    losangeles: 'US',
    seoul: 'KR',
    doha: 'QA',
  }
  const globalAliases = {
    nyc: 'newyorkcity',
    newyork: 'newyorkcity',
    dxb: 'dubai',
    bkk: 'bangkok',
    kl: 'kualalumpur',
    saigon: 'hochiminhcity',
    copenhagen: 'copenhagen',
    la: 'losangeles',
    hongkong: 'hongkong',
  }
  const keyFor = (s) => (Object.hasOwn(globalAliases, norm(s)) ? globalAliases[norm(s)] : norm(s))
  async function indexCities() {
    try {
      const blob = await getCityBlob()
      const raw = await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text()
      catalogue = raw.split('\n')
      regions = JSON.parse(catalogue.shift())
      for (let i = 0; i < catalogue.length; i++) {
        const row = catalogue[i],
          name = norm(row.slice(0, row.indexOf('|')))
        if (!name) continue
        const last = cityIndex.get(name)
        if (last === undefined) cityIndex.set(name, i)
        else if (Array.isArray(last)) last.push(i)
        else cityIndex.set(name, [last, i])
        if (i % 30000 === 29999) await new Promise((resolve) => setTimeout(resolve, 0))
      }
      cityCount = catalogue.length
      catalogueReady = true
    } catch {
      catalogue = []
      cityIndex.clear()
    }
  }
  function optionsFor(key) {
    const ids = cityIndex.get(key)
    if (ids === undefined) return []
    const points = (Array.isArray(ids) ? ids : [ids]).map((i) => {
      const [n, r, y, x] = catalogue[i].split('|'),
        [code, country, area] = regions[+r],
        ll = [+x / 1e4, +y / 1e4]
      return { n, ll, p: merc(...ll), code, country, area, source: 'GeoNames' }
    })
    const same = new Map()
    for (const o of points) {
      o.query = o.n + ' (' + [o.area, o.country].filter(Boolean).join(' · ') + ')'
      same.set(o.query, (same.get(o.query) || 0) + 1)
    }
    for (const o of points) if (same.get(o.query) > 1) o.query += ' ' + o.ll[1] + ' / ' + o.ll[0]
    return points.sort((a, b) => Number(b.code === preferred[key]) - Number(a.code === preferred[key]))
  }
  const where = (p) => p.query || p.n
  // The sample loads before the city index. Keep its two qualified GeoNames
  // entries available here without overriding unqualified place searches.
  const sampleCities = new Map([
    ['Dubai (AE)', [55.3093, 25.0773]],
    ['Bangkok (TH)', [100.5014, 13.754]],
  ])
  // A picked search result wins, then the built-in lists, then the places a
  // search offered for this text and the traveller still has to confirm.
  function matchesFor(s) {
    const str = s.trim()
    if (found.has(str)) return [found.get(str)]
    const local = localMatches(str)
    return local.length ? local : candidates.get(str) || []
  }
  function localMatches(s) {
    const str = s.trim(),
      key = keyFor(str.split('(')[0])
    const manual = str.match(/^(.{1,35}?)\s*@\s*([+-]?\d+(?:\.\d+)?)\s*[:/]\s*([+-]?\d+(?:\.\d+)?)$/)
    if (manual) {
      const n = manual[1].trim(),
        ll = [+manual[3], +manual[2]]
      if (!n || Math.abs(ll[0]) > 180 || Math.abs(ll[1]) > 85 || !ll.some(Boolean) || /[|,>→<>]/.test(n))
        return []
      return [{ n, ll, p: merc(...ll), query: str, source: 'manual' }]
    }
    if (str.includes('@')) return []
    if (!catalogueReady && sampleCities.has(str)) {
      const ll = sampleCities.get(str)
      return [{ n: str.split(' (')[0], ll, p: merc(...ll), query: str }]
    }
    const home = byName.get(key)
    if (home && !str.includes('(')) return [home]
    if (chosenPlaces.has(str)) return [chosenPlaces.get(str)]
    const items = optionsFor(key)
    if (str.includes('(')) {
      const q = norm(str)
      return items.filter(
        (o) =>
          o.query === str ||
          norm(o.query) === q ||
          norm(o.n + o.country) === q ||
          norm(o.n + o.code) === q ||
          norm(o.n + o.area) === q,
      )
    }
    return items
  }
  function resolveNames(names) {
    const places = [],
      ambiguous = new Map()
    for (const n of names) {
      const items = matchesFor(n)
      if (!items.length) {
        if (!n.trim()) throw Error('Enter a place at every stop.')
        const suggestions = citySuggestions(n).slice(0, 3)
        throw Error(
          '“' +
            n.trim() +
            '” ' +
            (catalogueReady ? 'was not found.' : 'is unavailable while the worldwide list is offline.') +
            (suggestions.length
              ? ' Try ' + suggestions.join(' or ') + '.'
              : ' Use a city or a custom point like Beach @15.49:73.83.'),
        )
      }
      if (items.length > 1) ambiguous.set(n.trim(), items)
      places.push(items[0])
    }
    if (ambiguous.size) throw Object.assign(Error('Confirm places with the same name.'), { ambiguous })
    return places
  }
  function askRegions(e, retry) {
    if (!e.ambiguous) return false
    const choices = Array.from(e.ambiguous)
    $('err').innerHTML =
      '<div class="region"><b>Which place did you mean?</b>' +
      choices
        .map(
          ([s, items], i) =>
            '<label>' +
            esc(s) +
            '<select id="region' +
            i +
            '">' +
            items.map((p, k) => '<option value="' + k + '">' + esc(p.query) + '</option>').join('') +
            '</select></label>',
        )
        .join('') +
      '<button type="button" class="primary wide" id="confirmCities">Use these places</button></div>'
    $('confirmCities').onclick = () => {
      choices.forEach(([s, items], i) => {
        const item = items[+$('region' + i).value]
        chosenPlaces.set(s, item)
        // The editor writes the label back, so the label has to resolve too.
        if (item.online) found.set(where(item), item)
      })
      $('err').textContent = ''
      retry()
    }
    $('confirmCities').scrollIntoView({ block: 'center' })
    return true
  }
  function citySuggestions(value) {
    const key = keyFor(value.split('(')[0])
    const local = PLACES.filter((p) => norm(p.n).startsWith(key))
      .slice(0, 8)
      .map((p) => p.n)
    if (key.length < 2) return local
    const first = optionsFor(key).map(where)
    const out = local.concat(first)
    if (out.length < 9)
      for (const id of cityIndex.keys()) {
        if (id !== key && id.startsWith(key)) {
          out.push(...optionsFor(id).slice(0, 3).map(where))
          if (out.length >= 12) break
        }
      }
    return out.slice(0, 30)
  }
  // Live place search with the free engines of the app's own search box
  // (src/lib/providers/free.ts): Open-Meteo for towns, Wikipedia for sights.
  // No key and no cost. Mappls stays out, because this is not a Mappls map.
  // Only the text in a stop leaves the device.
  const found = new Map(), // label or typed name -> the place it means
    candidates = new Map() // typed name -> places the traveller must confirm
  // A label goes back through the trip list parser, so drop its separators.
  const clean = (s) =>
    String(s || '')
      .replace(/\([^)]*\)/g, ' ')
      .replace(/[|,<>→@()]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 55)
      .trim()
  function onlinePlace(source, name, area, country, lat, lon) {
    const n = clean(name),
      ll = [Number(lon), Number(lat)]
    if (!n || lat == null || lon == null || !(Math.abs(ll[0]) <= 180 && Math.abs(ll[1]) <= 85)) return null
    const region =
      [clean(area), clean(country)].filter(Boolean).join(' · ') || ll[1].toFixed(2) + ' / ' + ll[0].toFixed(2)
    return { n, ll, p: merc(...ll), query: n + ' (' + region + ')', source, online: true }
  }
  async function searchOnline(text, signal) {
    const q = clean(text)
    if (q.length < 2) return []
    const read = (r) => {
      if (!r.ok) throw Error('Search failed')
      return r.json()
    }
    const wiki = new URLSearchParams({
      action: 'query',
      generator: 'search',
      gsrsearch: q,
      gsrlimit: '5',
      gsrnamespace: '0',
      prop: 'coordinates|description',
      format: 'json',
      origin: '*',
    })
    // Both hosts are fixed. The typed text is only ever an encoded query value.
    const [towns, sights] = await Promise.allSettled([
      fetch(
        `https://geocoding-api.open-meteo.com/v1/search?count=8&language=en&format=json&name=${encodeURIComponent(q)}`,
        { signal },
      ).then(read),
      fetch(`https://en.wikipedia.org/w/api.php?${wiki}`, { signal }).then(read),
    ])
    if (towns.status === 'rejected' && sights.status === 'rejected') throw towns.reason
    const list = [
      ...(towns.value?.results || [])
        // Places in India first. The order inside each group stays.
        .sort((a, b) => Number(b.country_code === 'IN') - Number(a.country_code === 'IN'))
        .map((r) => onlinePlace('Open-Meteo', r.name, r.admin1, r.country, r.latitude, r.longitude)),
      ...Object.values(sights.value?.query?.pages || {})
        .sort((a, b) => a.index - b.index)
        .map((r) =>
          onlinePlace('Wikipedia', r.title, r.description, '', r.coordinates?.[0]?.lat, r.coordinates?.[0]?.lon),
        ),
    ]
    const out = []
    for (const place of list) {
      if (!place || out.some((o) => norm(o.n) === norm(place.n) && hav(o.ll, place.ll) < 25)) continue
      if (out.some((o) => o.query === place.query))
        place.query = place.query.slice(0, -1) + ' · ' + place.ll[1].toFixed(2) + ' / ' + place.ll[0].toFixed(2) + ')'
      out.push(place)
    }
    return out.slice(0, 8)
  }
  // Search for typed or pasted names that the built-in lists do not have.
  // One exact name is taken as it is. Anything else is confirmed first.
  async function lookUp(names) {
    const unknown = [...new Set(names.map((n) => n.trim()))].filter(
      (n) => n && !n.includes('@') && !matchesFor(n).length,
    )
    for (const name of unknown.slice(0, 12)) {
      const stop = new AbortController(),
        timer = setTimeout(() => stop.abort(), 6000)
      try {
        const hits = await searchOnline(name, stop.signal),
          exact = hits.filter((h) => norm(h.n) === norm(clean(name)))
        if (exact.length === 1) {
          found.set(name, exact[0])
          found.set(exact[0].query, exact[0])
        } else if (hits.length) candidates.set(name, exact.length ? exact : hits.slice(0, 6))
      } catch {
        return // resolveNames reports the name it cannot find
      } finally {
        clearTimeout(timer)
      }
    }
  }
  // The list under a stop. It shows built-in matches at once, then live ones.
  let seek, seekTimer, seekRound = 0, options = [], active = -1
  function closeSuggestions() {
    clearTimeout(seekTimer)
    seek?.abort()
    seekRound++
    options = []
    active = -1
    const box = $('places')
    if (!box) return
    const input = box.previousElementSibling?.querySelector('input')
    input?.setAttribute('aria-expanded', 'false')
    input?.removeAttribute('aria-activedescendant')
    box.remove()
  }
  function showSuggestions(input, items, note) {
    let box = $('places')
    if (!box) {
      box = document.createElement('div')
      box.id = 'places'
      box.className = 'places'
      // Keep the focus, and the keyboard, on the input while a row is tapped.
      box.onmousedown = (e) => e.preventDefault()
      input.closest('.stop').after(box)
    }
    options = items
    active = -1
    input.removeAttribute('aria-activedescendant')
    input.setAttribute('aria-expanded', String(!!items.length))
    // Names come from the search services, so they only ever go in as text.
    const el = (tag, text = '') => {
      const node = document.createElement(tag)
      node.textContent = text
      return node
    }
    const list = el('ul')
    list.id = 'placeList'
    list.setAttribute('role', 'listbox')
    list.setAttribute('aria-label', 'Places')
    items.forEach(({ place }, k) => {
      const row = el('li')
      row.id = 'place' + k
      row.dataset.place = k
      row.setAttribute('role', 'option')
      row.setAttribute('aria-selected', 'false')
      const region = where(place).slice(place.n.length).replace(/^ \(|\)/g, '')
      row.append(el('b', place.n), el('small', region || 'Popular place'))
      row.onclick = () => pick(input, k)
      list.append(row)
    })
    box.replaceChildren(list)
    const sources = [...new Set(items.map((o) => o.place.source).filter(Boolean))]
    if (note || sources.length) {
      const status = el('p', note || 'Place search · ' + sources.join(' · '))
      status.setAttribute('role', 'status')
      box.append(status)
    }
  }
  function pick(input, k) {
    const option = options[k]
    if (!option) return
    input.value = option.label
    if (option.place.online) found.set(option.label, option.place)
    closeSuggestions()
  }
  function suggestKeys(e) {
    if (!options.length || !e.target.matches('.stop input')) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      active = (active + (e.key === 'ArrowDown' ? 1 : active < 0 ? 0 : -1) + options.length) % options.length
      document.querySelectorAll('[data-place]').forEach((row, k) => row.setAttribute('aria-selected', k === active))
      e.target.setAttribute('aria-activedescendant', 'place' + active)
      $('place' + active).scrollIntoView({ block: 'nearest' })
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault()
      pick(e.target, active)
    } else if (e.key === 'Escape') {
      // Close the list only. The dialog stays open.
      e.preventDefault()
      closeSuggestions()
    }
  }
  function suggest(input) {
    if (!input.matches('.stop input')) return
    closeSuggestions()
    const text = input.value
    if (clean(text).length < 2 || text.includes('@') || found.has(text)) return
    const local = citySuggestions(text)
      .slice(0, 4)
      .map((label) => ({ label, place: localMatches(label)[0] }))
      .filter((o) => o.place)
    showSuggestions(input, local, 'Searching…')
    const round = seekRound
    seekTimer = setTimeout(async () => {
      seek = new AbortController()
      const stop = seek,
        timer = setTimeout(() => stop.abort(), 6000)
      let hits = [],
        failed = false
      try {
        hits = await searchOnline(text, stop.signal)
      } catch {
        failed = true
      }
      clearTimeout(timer)
      if (round !== seekRound || !input.isConnected) return
      const more = hits
        .filter((h) => !local.some((o) => norm(o.place.n) === norm(h.n) && hav(o.place.ll, h.ll) < 25))
        .map((place) => ({ label: place.query, place }))
      const all = local.concat(more).slice(0, 8)
      showSuggestions(
        input,
        all,
        failed ? 'Live search is unavailable right now.' : all.length ? '' : 'No place found. Check the spelling.',
      )
    }, 280)
  }
  const regionOnly = (ll) => ll[0] >= 65 && ll[0] <= 99 && ll[1] >= 4 && ll[1] <= 37
  function globalMerc(ll) {
    const [lon, lat] = ll
    return [((lon + 180) * 4096) / 360, 2048 - (Math.asinh(Math.tan((lat * Math.PI) / 180)) * 2048) / Math.PI]
  }
  function worldTrips(trips) {
    const xs = trips.flatMap((t) => t.stops.map((s) => globalMerc(s.ll)[0])).sort((a, b) => a - b)
    let gap = -1,
      edge = xs[0]
    xs.forEach((x, i) => {
      const next = xs[i + 1] ?? xs[0] + 4096
      if (next - x > gap) {
        gap = next - x
        edge = next % 4096
      }
    })
    return trips.map((t) => {
      let prev
      const stops = t.stops.map((stop) => {
        const p = globalMerc(stop.ll)
        if (p[0] < edge - 0.00001) p[0] += 4096
        if (prev != null) p[0] += 4096 * Math.round((prev - p[0]) / 4096)
        prev = p[0]
        return { ...stop, p }
      })
      return { ...t, stops }
    })
  }
  // Blend the local relief into the matching Mercator bounds. The camera can
  // cross the atlas edge without a tile seam or a switch of projections.
  let localLayer
  function regionalOverlay() {
    if (localLayer) return localLayer
    const layer = document.createElement('canvas')
    layer.width = TW / 2
    layer.height = TH / 2
    const ctx = layer.getContext('2d')
    ctx.drawImage(atlas, 0, 0, layer.width, layer.height)
    ctx.globalCompositeOperation = 'destination-in'
    for (const vertical of [true, false]) {
      const mask = ctx.createLinearGradient(0, 0, vertical ? 0 : layer.width, vertical ? layer.height : 0)
      mask.addColorStop(0, 'transparent')
      mask.addColorStop(0.15, 'black')
      mask.addColorStop(0.85, 'black')
      mask.addColorStop(1, 'transparent')
      ctx.fillStyle = mask
      ctx.fillRect(0, 0, layer.width, layer.height)
    }
    localLayer = layer
    return layer
  }
  function worldTerrain(g, cam, style, network) {
    const [x, y, s, yaw, pitch] = cam,
      a = Math.cos(pitch),
      r = Math.sin(yaw),
      c = Math.cos(yaw),
      base = style === 2 ? '#fff3d9' : '#061827'
    g.save()
    g.fillStyle = base
    g.fillRect(0, 0, W, H)
    g.translate(540, 960)
    g.scale(s, s * a)
    g.rotate(yaw)
    g.translate(-x, -y)
    const radius = Math.min(2048, 1450 / s),
      top = Math.max(0, y - 1580 / s),
      bottom = Math.min(4096, y + 1580 / s)
    g.save()
    g.beginPath()
    g.rect(x - radius, top, radius * 2, bottom - top)
    g.clip()
    g.imageSmoothingEnabled = true
    g.imageSmoothingQuality = 'high'
    g.filter =
      [
        'none',
        'grayscale(.9) sepia(.7) hue-rotate(154deg) brightness(.47)',
        'grayscale(.58) sepia(.85) brightness(1.36)',
      ][style] || 'grayscale(1)'
    const tile = Math.floor(x / 4096)
    for (let n = tile - 1; n <= tile + 1; n++) {
      const left = Math.max(x - radius, n * 4096),
        right = Math.min(x + radius, (n + 1) * 4096)
      if (right - left > 0.001)
        g.drawImage(
          worldImage,
          left - n * 4096,
          top,
          right - left,
          bottom - top,
          left,
          top,
          right - left,
          bottom - top,
        )
      const west = n * 4096 + X0 * 32,
        north = Y0 * 32
      if (network && right > west && left < west + TW / 8 && bottom > north && top < north + TH / 8) {
        g.drawImage(regionalOverlay(), west, north, TW / 8, TH / 8)
      }
    }
    g.restore()
    for (const flip of [false, true]) {
      const grad = g.createLinearGradient(0, flip ? 4096 : 0, 0, flip ? 3886 : 210)
      grad.addColorStop(0, base)
      grad.addColorStop(1, shade(base, 0))
      g.fillStyle = grad
      g.fillRect(x - radius, flip ? 3886 : 0, radius * 2, 210)
    }
    g.restore()
    return (p, h = 0) => {
      const dx = p[0] - x,
        dy = p[1] - y
      return [540 + (c * dx - r * dy) * s, 960 + ((r * dx + c * dy) * a - h * Math.sin(pitch)) * s]
    }
  }

  const hues = ['#ffae32', '#ff624f', '#3ee2df', '#c5a1ff', '#ffe368', '#ff88b9', '#87f7ab', '#6eb6ff']
  const inks = ['#d94b19', '#b23044', '#007a88', '#7c4bab', '#a96600', '#b33874', '#207753', '#1b5fb6']
  const themes = [
    { name: 'Atlas', base: '#05121e', fg: '#fffdf4', accent: '#ffc654' },
    { name: 'Midnight', base: '#05121e', fg: '#fffdf4', accent: '#96e8ff' },
    { name: 'Postcard', base: '#fff3d9', fg: '#132e39', accent: '#c63615', light: true },
    {
      name: 'Sunset',
      base: '#38152c',
      fg: '#fff6db',
      accent: '#ffbf61',
      tones: ['#53204e', '#acbc39'],
      palette: ['#ffdb64', '#ff8c92', '#6bfff2', '#f3beff', '#fff6c2'],
    },
    {
      name: 'Blueprint',
      base: '#092884',
      fg: '#edfcff',
      accent: '#80ecff',
      tones: ['#0d2b84', '#67ae77'],
      face: 'monospace',
      palette: ['#ffeb77', '#ff967d', '#63ffdd', '#f7a7ff', '#ffffff'],
    },
    {
      name: 'Sakura',
      base: '#ffe5eb',
      fg: '#541e40',
      accent: '#b4215b',
      tones: ['#e297b4', '#1c6050'],
      light: true,
      face: 'Sora',
      palette: ['#b30e53', '#7550af', '#087481', '#9e3924', '#364783'],
    },
    {
      name: 'Monsoon',
      base: '#022921',
      fg: '#fff7df',
      accent: '#ffda82',
      tones: ['#023532', '#8ac284'],
      face: 'Georgia',
      palette: ['#ffdc73', '#f79660', '#3cecc5', '#ecc0ff', '#fbffda'],
    },
    {
      name: 'Noir',
      base: '#101012',
      fg: '#fcfaf4',
      accent: '#ff6659',
      tones: ['#0f0f10', '#cecece'],
      palette: ['#ff5049', '#ffbb79', '#efefef', '#ff8075', '#ffdcac'],
    },
    {
      name: 'Pop',
      base: '#ffda3b',
      fg: '#192444',
      accent: '#b71a4b',
      tones: ['#49c6d6', '#b82b1c'],
      light: true,
      face: 'Sora',
      palette: ['#cf1643', '#233bb3', '#007253', '#982aa1', '#a33806'],
    },
  ]
  const trackColor = (i, style) => {
    const look = themes[style],
      palette = look.palette || (look.light ? inks : hues)
    return palette[i % palette.length]
  }
  // Both relief and flat maps use the same pair of ink colours.
  // The first is the shadow. The second adds the range from shadow to highlight.
  function gradeMap(g, look) {
    if (!look.tones) return
    g.save()
    g.globalCompositeOperation = 'multiply'
    g.fillStyle = look.tones[1]
    g.fillRect(0, 0, W, H)
    g.globalCompositeOperation = 'lighter'
    g.fillStyle = look.tones[0]
    g.fillRect(0, 0, W, H)
    g.restore()
  }
  function decorateMap(g, look) {
    const { name, accent, fg } = look
    g.save()
    const stroke = (d, color, width) => {
      g.strokeStyle = color
      g.lineWidth = width
      g.stroke(new Path2D(d))
    }
    if (name === 'Blueprint') {
      g.strokeStyle = '#bcf5ff2a'
      g.lineWidth = 1.7
      g.beginPath()
      for (let x = 0; x < W; x += 90) {
        g.moveTo(x, 0)
        g.lineTo(x, H)
      }
      for (let y = 60; y < H; y += 90) {
        g.moveTo(0, y)
        g.lineTo(W, y)
      }
      g.stroke()
      for (let x = 90; x < W; x += 180)
        for (let y = 150; y < H; y += 180) {
          g.fillStyle = '#b0f2ff73'
          g.fillRect(x - 8, y - 1, 16, 2)
          g.fillRect(x - 1, y - 8, 2, 16)
        }
      g.strokeStyle = '#bff7ffb0'
      g.lineWidth = 2
      g.strokeRect(35, 58, 1010, 1780)
    } else if (name === 'Sunset') {
      for (const x of [0, 1034]) {
        g.fillStyle = '#200f20cb'
        g.fillRect(x, 0, 46, H)
        g.fillStyle = '#ffd6939c'
        for (let i = 0; i < 30; i++) {
          g.beginPath()
          g.roundRect(x + 11, 16 + 64 * i, 24, 32, 5)
          g.fill()
        }
      }
      const glow = g.createRadialGradient(830, 460, 20, 830, 460, 780)
      glow.addColorStop(0, '#ff934553')
      glow.addColorStop(1, '#ff5d2400')
      g.fillStyle = glow
      g.fillRect(0, 0, W, H)
    } else if (name === 'Monsoon') {
      g.lineWidth = 2
      g.strokeStyle = '#ffdf926e'
      g.strokeRect(36, 52, 1008, 1782)
      for (let i = 0; i < 4; i++) {
        g.save()
        g.translate(i % 2 ? 1044 : 36, i < 2 ? 52 : 1834)
        g.scale(i % 2 ? -1 : 1, i < 2 ? 1 : -1)
        stroke('M0 105V0H105 M0 63Q40 42 63 0 M8 8L34 12L12 34Z', accent, 4)
        g.restore()
      }
    } else if (name === 'Sakura') {
      for (let i = 0; i < 24; i++) {
        g.save()
        g.translate(i % 2 ? W - 30 - ((i * 37) % 151) : 30 + ((i * 29) % 136), 60 + ((i * 197) % 1680))
        g.rotate(i * 2.37)
        g.scale(0.7 + (i % 5) * 0.21, 0.7 + (i % 5) * 0.21)
        g.fillStyle = i % 3 ? '#c7347145' : '#fff5f9c9'
        g.fill(new Path2D('M0 25 Q-29 3 -9 -19 L0 -10 L6 -20 Q26 -5 0 25'))
        g.restore()
      }
    } else if (name === 'Noir') {
      g.fillStyle = accent
      g.fillRect(450, 74, 180, 10)
      g.fillRect(450, 1748, 180, 7)
      for (let i = 0; i < 4; i++) {
        g.save()
        g.translate(i % 2 ? 1024 : 56, i < 2 ? 78 : 1800)
        g.scale(i % 2 ? -1 : 1, i < 2 ? 1 : -1)
        stroke('M0 62V0H62', fg, 6)
        g.restore()
      }
    } else if (name === 'Pop') {
      for (let y = 0; y < H; y += 23)
        for (let i = 0; i < 7; i++) {
          g.fillStyle = '#28204a47'
          const r = 5 - i * 0.66
          for (const x of [8 + i * 21 + (y % 2) * 9, W - 8 - i * 21 - (y % 2) * 9]) {
            g.beginPath()
            g.arc(x, y, r, 0, Math.PI * 2)
            g.fill()
          }
        }
    }
    g.restore()
  }

  // Simplified OSRM road traces, © OpenStreetMap contributors (ODbL).
  // https://www.openstreetmap.org/copyright · https://routing.openstreetmap.de/
  const roadTracks = {
    '78.49,17.39,74.48,19.76': {
      via: 'Udgir',
      portion: 0.369,
      km: 601.1234,
      pts: [
        [0, 0],
        [0.0197, -0.0063],
        [0.0293, -0.0146],
        [0.0506, -0.0142],
        [0.0676, -0.0014],
        [0.0895, -0.006],
        [0.1116, -0.0126],
        [0.1315, -0.0202],
        [0.1533, -0.0279],
        [0.1745, -0.0364],
        [0.1953, -0.0433],
        [0.2084, -0.0286],
        [0.2239, -0.0133],
        [0.2443, -0.0106],
        [0.2653, -0.0191],
        [0.2862, -0.0123],
        [0.3059, -0.0019],
        [0.3223, 0.0126],
        [0.3435, 0.0182],
        [0.3612, 0.033],
        [0.38, 0.0247],
        [0.3984, 0.0145],
        [0.4202, 0.0134],
        [0.4381, 0.0063],
        [0.4602, 0.0057],
        [0.4794, -0.0029],
        [0.5007, 0.0049],
        [0.5221, 0.0095],
        [0.5437, 0.0035],
        [0.5634, -0.0064],
        [0.5838, -0.0169],
        [0.6063, -0.0241],
        [0.6273, -0.0305],
        [0.6491, -0.0347],
        [0.6705, -0.0414],
        [0.6836, -0.0608],
        [0.7037, -0.0677],
        [0.7163, -0.0825],
        [0.729, -0.1004],
        [0.7508, -0.1021],
        [0.7732, -0.1033],
        [0.7943, -0.099],
        [0.8162, -0.0972],
        [0.8374, -0.0957],
        [0.8594, -0.0964],
        [0.8798, -0.0938],
        [0.8985, -0.0834],
        [0.9138, -0.0673],
        [0.9282, -0.0503],
        [0.9508, -0.0425],
        [0.9704, -0.0314],
        [0.9877, -0.0168],
        [1, 0],
      ],
    },
    '78.49,17.39,76.46,15.34': {
      via: 'Raichur',
      portion: 0.568,
      km: 361.6197,
      pts: [
        [0, 0],
        [0.0174, 0.0002],
        [0.0376, -0.0037],
        [0.0586, -0.006],
        [0.0804, -0.006],
        [0.1019, -0.0072],
        [0.1226, -0.0124],
        [0.1448, -0.0122],
        [0.1648, -0.0192],
        [0.1829, -0.0313],
        [0.2016, -0.0428],
        [0.2208, -0.0534],
        [0.2419, -0.0625],
        [0.2587, -0.0507],
        [0.2756, -0.0383],
        [0.2954, -0.0366],
        [0.3168, -0.0311],
        [0.338, -0.0266],
        [0.3586, -0.0238],
        [0.3736, -0.012],
        [0.3913, 0.0002],
        [0.4097, 0.0107],
        [0.4299, 0.0169],
        [0.4511, 0.0189],
        [0.4692, 0.0268],
        [0.4883, 0.0354],
        [0.5106, 0.0348],
        [0.5309, 0.0299],
        [0.5476, 0.0154],
        [0.5606, -0.0019],
        [0.5773, -0.0016],
        [0.5938, 0.0133],
        [0.6114, 0.0074],
        [0.6338, 0.0103],
        [0.6538, 0.0059],
        [0.6698, 0.0131],
        [0.6918, 0.0122],
        [0.7088, 0.0258],
        [0.7289, 0.0312],
        [0.75, 0.035],
        [0.7697, 0.0381],
        [0.7915, 0.039],
        [0.812, 0.0325],
        [0.8323, 0.0254],
        [0.8523, 0.0206],
        [0.8732, 0.0178],
        [0.8933, 0.0117],
        [0.9134, 0.004],
        [0.9346, 0.0048],
        [0.9538, 0.0048],
        [0.9694, -0.0029],
        [0.9892, -0.004],
        [1, 0],
      ],
    },
  }

  // Time comes only from the playhead. Seeking, preview and export use the same pose.
  function legTimes(km, dist) {
    const times = [0]
    for (const d of km) times.push(times.at(-1) + 0.48 / km.length + (0.52 * d) / dist)
    times[km.length] = 1
    return times
  }
  // Brake to a standstill before a return along the same road or track.
  // Keep the pin visible during the brief cut to the forward-facing departure.
  function stopHold(leg, k) {
    if (leg.mode === 'fly' || k <= 0 || k >= leg.times.length - 1) return 0
    const a = leg.stops[k - 1].p,
      b = leg.stops[k + 1].p
    if (a[0] !== b[0] || a[1] !== b[1]) return 0
    const t = leg.times
    return Math.min(
      0.18 / (leg.span * (leg.travelSpan || 0.74)),
      0.2 * (t[k] - t[k - 1]),
      0.2 * (t[k + 1] - t[k]),
    )
  }
  function vehicleOpacity(leg, travel) {
    let alpha = ease(Math.min(travel, 1 - travel) * 14)
    for (let k = 1; k < leg.times.length - 1; k++) {
      const hold = stopHold(leg, k)
      if (hold) alpha *= ease((Math.abs(travel - leg.times[k]) / hold - 0.24) / 0.74)
    }
    return alpha
  }
  function progress(leg, j, travel) {
    const begin = leg.times[j] + stopHold(leg, j),
      end = leg.times[j + 1] - stopHold(leg, j + 1)
    const u = clamp((travel - begin) / (end - begin))
    // Ramp into cruising speed and brake symmetrically at a stop.
    const k = 0.21
    if (u < k) return (u * u) / (2 * k * (1 - k))
    if (u > 1 - k) return 1 - (1 - u) ** 2 / (2 * k * (1 - k))
    return (u - k / 2) / (1 - k)
  }
  function travelled(leg, travel) {
    return leg.km.reduce((sum, d, j) => sum + d * progress(leg, j, travel), 0)
  }
  // Road coordinates are expressed along and across the chord between stops.
  // Smooth once, then measure along the route to keep motion even around bends.
  function roadProfile(a, b) {
    const forward = roadTracks[[...a, ...b].join(',')]
    const trace = forward || roadTracks[[...b, ...a].join(',')]
    const reverse = trace ? !forward : a[0] > b[0] || (a[0] === b[0] && a[1] > b[1])
    let pts
    if (trace) pts = trace.pts
    else {
      // An offline illustration for pairs without a saved road. Keep it
      // deterministic across seeks, return legs, styles and video export.
      const phase = Math.cos((a[0] + b[0]) * 3 + (a[1] + b[1]) * 7)
      pts = Array.from({ length: 29 }, (_, j) => {
        const f = j / 28,
          t = Math.PI * f
        return [
          f,
          Math.sin(t) *
            (0.043 * phase +
              0.05 * Math.sin(3 * t + phase) +
              0.019 * Math.sin(7 * t - phase) +
              0.009 * Math.sin(11 * t)),
        ]
      })
    }
    if (reverse)
      pts = pts
        .slice()
        .reverse()
        .map(([x, y]) => [1 - x, -y])
    for (let pass = 0; pass < (trace ? 7 : 4); pass++) {
      pts = pts.map((p, i) =>
        !i || i === pts.length - 1 ? p : p.map((v, k) => (pts[i - 1][k] + 2 * v + pts[i + 1][k]) / 4),
      )
    }
    const lengths = [0]
    for (let i = 1; i < pts.length; i++) {
      const [x, y] = pts[i],
        prev = pts[i - 1]
      lengths.push(lengths.at(-1) + Math.hypot(x - prev[0], y - prev[1]))
    }
    const points = [[0, 0]]
    let j = 1
    for (let k = 1; k < 96; k++) {
      const pos = (k * lengths.at(-1)) / 96
      while (lengths[j] < pos) j++
      const f = (pos - lengths[j - 1]) / (lengths[j] - lengths[j - 1])
      points.push(pts[j - 1].map((v, i) => mix(v, pts[j][i], f)))
    }
    points.push([1, 0])
    return {
      points,
      km: trace?.km,
      via: trace?.via,
      portion: trace && (reverse ? 1 - trace.portion : trace.portion),
    }
  }
  // Only project the fixed stops. Terrain height under the vehicle must not steer it.
  function routeArcs(leg, project) {
    const points = leg.stops.map((stop) => project(stop.p))
    return leg.km.map((_, j) => {
      const [x, y] = points[j],
        dx = points[j + 1][0] - x,
        dy = points[j + 1][1] - y
      const road = leg.roads?.[j]
      if (road) return { points: road.points.map(([u, v]) => [x + dx * u - dy * v, y + dy * u + dx * v]) }
      const curve = leg.mode !== 'fly' ? 0 : leg.loop ? 0.102 : (j % 2 ? -1 : 1) * 0.145
      return { x, y, dx, dy, cx: -dy * 4 * curve, cy: dx * 4 * curve }
    })
  }
  function roadPoint(points, f) {
    const n = clamp(f) * (points.length - 1),
      i = Math.min(Math.floor(n), points.length - 2)
    return [mix(points[i][0], points[i + 1][0], n - i), mix(points[i][1], points[i + 1][1], n - i)]
  }
  function arcPose(arc, f) {
    if (arc.points) {
      // Read the tangent across a short section of road under the vehicle.
      let dx = 0,
        dy = 0
      for (let k = 1; k <= 7; k++) {
        const a = roadPoint(arc.points, f - k * 0.013),
          b = roadPoint(arc.points, f + k * 0.013)
        dx += b[0] - a[0]
        dy += b[1] - a[1]
      }
      return [...roadPoint(arc.points, f), Math.atan2(dy, dx)]
    }
    const { x, y, dx, dy, cx, cy } = arc
    const bend = f * (1 - f),
      slope = 1 - 2 * f
    return [x + dx * f + cx * bend, y + dy * f + cy * bend, Math.atan2(dy + cy * slope, dx + cx * slope)]
  }
  function routeStroke(arc, f) {
    if (arc.points) {
      const path = new Path2D()
      path.moveTo(...arc.points[0])
      for (let k = 1; k < f * (arc.points.length - 1); k++) path.lineTo(...arc.points[k])
      path.lineTo(...roadPoint(arc.points, f))
      return path
    }
    const p = new Path2D(),
      { x, y, dx, dy, cx, cy } = arc
    const [ex, ey] = arcPose(arc, f)
    p.moveTo(x, y)
    p.quadraticCurveTo(x + ((dx + cx) * f) / 2, y + ((dy + cy) * f) / 2, ex, ey)
    return p
  }
  function turnAngles(arcs) {
    return arcs.map((arc, k) => {
      if (!k) return 0
      const angle = arcPose(arc, 0)[2] - arcPose(arcs[k - 1], 1)[2]
      return Math.atan2(Math.sin(angle), Math.cos(angle))
    })
  }
  function routePose(arcs, leg, j, t) {
    const pose = arcPose(arcs[j], progress(leg, j, t))
    const times = leg.times
    for (const k of [j, j + 1]) {
      if (k === 0 || k >= arcs.length || stopHold(leg, k)) continue
      const before = times[k] - times[k - 1],
        after = times[k + 1] - times[k]
      const turnTime = leg.roads ? 0.43 / (leg.loop ? 0.74 : 0.66) : 0.32 / 0.66
      const window = Math.min(turnTime / leg.span, 0.46 * before, 0.46 * after)
      const delta = t - times[k]
      if (Math.abs(delta) >= window) continue
      const a = arcPose(arcs[k - 1], 1)[2],
        b = arcPose(arcs[k], 0)[2]
      // Use the same direction at every camera angle, even for a near U-turn.
      const turn = b - a + 2 * Math.PI * Math.round((leg.turns[k] - (b - a)) / (2 * Math.PI))
      const blend = ease(0.5 + (0.5 * delta) / window)
      if (leg.roads) {
        // Finish steering into a bend before pivoting to the next road.
        const tangent = delta < 0 ? a : b
        const residual = Math.atan2(Math.sin(pose[2] - tangent), Math.cos(pose[2] - tangent))
        pose[2] = a + turn * blend + residual * ease(Math.abs(delta) / window)
      } else pose[2] += turn * (delta < 0 ? blend : blend - 1)
    }
    return pose
  }

  const artPaths = new Map()
  function vehicle(g, mode, x, y, theta, color, big) {
    g.save()
    g.translate(x, y)
    g.rotate(theta + Math.PI / 2)
    const scale = (big ? 1.28 : 0.86) * (mode === 'bike' ? 0.75 : mode === 'car' ? 0.68 : 1)
    g.scale(scale, scale)
    const ink = '#102138',
      white = '#fffefa',
      grey = '#b5cde2',
      glass = '#214563',
      sky = '#75c6e9'
    const path = (d) => {
      if (!artPaths.has(d)) artPaths.set(d, new Path2D(d))
      return artPaths.get(d)
    }
    const fill = (d, c) => {
      g.fillStyle = c
      g.fill(path(d))
    }
    const rect = (x, y, w, h, r, c) => {
      g.fillStyle = c
      g.beginPath()
      g.roundRect(x, y, w, h, r)
      g.fill()
    }
    const oval = (x, y, rx, ry, c) => {
      g.fillStyle = c
      g.beginPath()
      g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
      g.fill()
    }
    const body = (d, c = white) => {
      g.save()
      g.shadowColor = '#041424ac'
      g.shadowBlur = 12
      g.shadowOffsetY = 7
      g.lineJoin = 'round'
      g.strokeStyle = ink
      g.lineWidth = 5
      g.stroke(path(d))
      g.restore()
      fill(d, c)
    }
    if (mode === 'fly') {
      body(
        'M0 -55 Q7 -54 8 -35 L9 -14 L51 14 L51 22 L9 10 L6 34 L20 45 L20 51 L0 46 L-20 51 L-20 45 L-6 34 L-9 10 L-51 22 L-51 14 L-9 -14 L-8 -35 Q-7 -54 0 -55 Z',
      )
      fill('M0 -42 L5 -34 L7 7 L4 39 L0 46 Z M9 3 L51 18 L51 22 L9 10 Z M-9 3 L-51 18 L-51 22 L-9 10 Z', grey)
      fill(
        'M-5 25 L0 28 L5 25 L4 41 L0 45 L-4 41 Z M-41 8 L-51 14 L-51 22 L-41 19 Z M41 8 L51 14 L51 22 L41 19 Z',
        color,
      )
      fill('M-5 -39 Q0 -45 5 -39 L5 -35 Q0 -39 -5 -35 Z', ink)
    } else if (mode === 'car') {
      for (const x of [-28, 19]) for (const y of [-36, 19]) rect(x, y, 9, 19, 3, ink)
      body('M-25 -32 Q-24 -49 -13 -50 Q0 -53 13 -50 Q24 -49 25 -32 L25 35 Q25 49 13 50 H-13 Q-25 49 -25 35Z')
      rect(-5, -50, 10, 99, 4, color)
      rect(12, -31, 9, 67, 4, grey)
      fill('M-22 -12 Q-21 -29 0 -28 Q21 -29 22 -12 L21 26 Q17 38 0 38 Q-17 38 -21 26Z', ink)
      fill('M-19 -20 Q0 -29 19 -20 L14 -7 Q0 -11 -14 -7Z M-16 22 Q0 26 16 22 L18 30 Q0 38 -18 30Z', glass)
      fill('M-18 -19 Q-5 -25 11 -22 L2 -12 -13 -10Z', sky)
      rect(-14, -6, 28, 27, 5, white)
      rect(-5, -6, 10, 27, 1, color)
      for (const side of [-1, 1]) {
        g.save()
        g.scale(side, 1)
        rect(23, -14, 9, 7, 3, ink)
        rect(24, -15, 8, 5, 2, white)
        rect(16, -2, 4, 19, 2, sky)
        fill('M8 -45 L17 -46 22 -36 14 -39Z', ink)
        rect(10, 39, 11, 6, 2, '#ee3c38')
        g.restore()
      }
    } else if (mode === 'train') {
      rect(-11, 0, 22, 15, 3, ink)
      body('M-19 14 Q-19 10 -14 10 H14 Q19 10 19 14 V62 Q19 67 14 67 H-14 Q-19 67 -19 62Z')
      body('M-19 0 V-38 Q-18 -63 -6 -69 Q0 -73 6 -69 Q18 -63 19 -38 V0 Q19 5 14 5 H-14 Q-19 5 -19 0Z')
      fill('M-14 -47 Q0 -61 14 -47 L11 -34 Q0 -38 -11 -34Z', ink)
      fill('M-11 -46 Q-6 -51 8 -49 L-3 -39 -10 -38Z', sky)
      for (const x of [-18, 12]) {
        rect(x, -33, 6, 35, 2, color)
        rect(x, 12, 6, 52, 2, color)
        for (const y of [-29, -19, -9, 16, 26, 36, 46, 56]) rect(x + 1, y, 4, 6, 1, ink)
      }
      for (const y of [-29, 16, 42]) {
        rect(-9, y, 18, 19, 3, grey)
        for (let i = 0; i < 3; i++) rect(-6, y + 4 + i * 5, 12, 2, 1, glass)
      }
      fill('M-11 -58 Q0 -75 11 -58 L0 -61Z', color)
      rect(-12, 61, 24, 4, 2, '#ef5944')
    } else {
      // Top-down motorcycle with tyres, forks, tank, rider, visor and exhaust.
      body('M-7 -33V-47Q0 -56 7 -47V-33L13 -25L17 -8L14 21L8 34V48H-8V34L-14 21L-17 -8L-13 -25Z', ink)
      rect(-5, -51, 10, 25, 5, grey)
      rect(-5, 30, 10, 20, 4, grey)
      rect(-4, 28, 8, 22, 3, ink)
      rect(-4, -51, 8, 21, 4, ink)
      for (const s of [-1, 1]) {
        g.save()
        g.scale(s, 1)
        rect(7, -36, 4, 17, 2, white)
        rect(10, 13, 6, 23, 3, grey)
        rect(12, -24, 18, 6, 3, ink)
        rect(21, -24, 10, 4, 2, white)
        fill('M18 -20 L22 -32 L25 -32 L21 -20Z', ink)
        oval(24, -32, 5, 4, white)
        rect(12, 2, 6, 13, 3, ink)
        g.restore()
      }
      body('M0 -42 Q15 -42 15 -28 L11 -20 L-11 -20 L-15 -28 Q-15 -42 0 -42Z')
      fill('M-10 -31 Q0 -39 10 -31 L7 -25H-7Z', glass)
      fill('M-11 11H11L9 32Q0 42 -9 32Z', white)
      rect(-7, 23, 14, 8, 3, '#ff413e')
      body(
        'M-8 -6 L-17 -2 L-23 -17 L-17 -21 L-9 -14 L9 -14 L17 -21 L23 -17 L17 -2 L8 -6 L12 15 Q0 26 -12 15Z',
        color,
      )
      rect(-10, 3, 20, 14, 5, ink)
      rect(-7, 4, 14, 5, 2, white)
      oval(0, -8, 14, 15, ink)
      oval(0, -9, 12, 13, white)
      fill('M-11 -14 Q0 -23 11 -14 L10 -8 Q0 -14 -10 -8Z', glass)
      rect(-3, -9, 6, 12, 2, color)
    }
    g.restore()
  }

  const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
  const modes = {
    fly: ['Flight', 'plane', 'AIR'],
    train: ['Train', 'train-front', 'RAIL'],
    car: ['Car', 'car-front', 'CAR'],
    bike: ['Bike', 'motorbike', 'BIKE'],
  }
  const shade = (s, a) =>
    s +
    Math.round(clamp(a) * 255)
      .toString(16)
      .padStart(2, '0')
  const scaled = (cam, n) => cam.map((v, i) => (i === 2 ? v * n : v))
  function fit(stops, wide = false) {
    const x = stops.map((p) => p.p[0]),
      y = stops.map((p) => p.p[1]),
      x1 = Math.min(...x),
      x2 = Math.max(...x),
      y1 = Math.min(...y),
      y2 = Math.max(...y)
    const s = Math.min(
      (wide ? 734 : 668) / Math.max(x2 - x1, 1),
      (wide ? 832 : 774) / Math.max(y2 - y1, 1),
      wide ? 1.6 : 3.25,
    )
    return [(x1 + x2) / 2, (y1 + y2) / 2 + (wide ? 16 : 32) / s, s, 0, wide ? 0.14 : 0.45]
  }
  function sharedHome(trips) {
    const first = trips[0].stops[0]
    const same = (p) => p.ll[0] === first.ll[0] && p.ll[1] === first.ll[1]
    return trips.length > 1 && trips.every((t) => same(t.stops[0]) && same(t.stops.at(-1))) ? first : null
  }
  function homeCamera(home, points) {
    const [x, y] = home.p
    const dx = Math.max(1, ...points.map((p) => Math.abs(p.p[0] - x)))
    const dy = Math.max(1, ...points.map((p) => Math.abs(p.p[1] - y)))
    return [x, y, Math.min(400 / dx, 387 / dy, 13), 0, 0.1]
  }
  function planReel(state) {
    // The opening view extends past the edges of the local terrain tiles.
    const connected = !!sharedHome(state.trips)
    const world = connected || state.trips.some((t) => t.stops.some((p) => !regionOnly(p.ll)))
    const trips = world ? worldTrips(state.trips) : state.trips,
      legs = [],
      all = trips.flatMap((t) => t.stops),
      home = connected ? all[0] : null
    const wide = home ? homeCamera(home, all) : fit(all, true),
      seen = []
    const intro = home ? 3.85 : 2.35,
      end = 2.65
    let time = intro,
      sum = 0,
      flights = 0
    for (const [i, trip] of trips.entries()) {
      const stops = trip.stops,
        isRoad = trip.mode === 'car' || trip.mode === 'bike'
      const roads = isRoad ? stops.slice(1).map((b, k) => roadProfile(stops[k].ll, b.ll)) : null
      const km = stops.slice(1).map((b, k) => roads?.[k].km ?? hav(stops[k].ll, b.ll)),
        dist = km.reduce((a, b) => a + b, 0)
      const loop = !!home && stops.length === 3
      const span =
        (loop
          ? isRoad
            ? 4.08
            : trip.mode === 'train'
              ? 3
              : 2.72
          : (2.84 + (km.length - 1) * 0.55) * (isRoad ? 1.32 : 1)) * state.pace
      const travelSpan = home ? (isRoad ? 0.82 : trip.mode === 'train' ? 0.8 : 0.74) : 0.66
      seen.push(...stops)
      const cam = home ? homeCamera(home, seen) : fit(stops)
      if (!home) cam[3] = (i % 2 ? -1 : 1) * 0.085
      const leg = {
        ...trip,
        i,
        km,
        dist,
        loop,
        roads,
        travelSpan,
        times: legTimes(km, dist),
        start: time,
        span,
        cam,
        base: sum,
      }
      leg.turns = turnAngles(routeArcs(leg, (p) => p))
      legs.push(leg)
      time += span
      sum += dist
      if (trip.mode === 'fly') flights += km.length
    }
    return {
      world,
      home,
      legs,
      wide,
      all,
      intro,
      finish: time,
      duration: time + end,
      total: sum,
      count: new Set(all.map((p) => p.ll.join(','))).size,
      flights,
    }
  }
  function homeScene(t, P) {
    const first = P.legs[0]
    if (t < first.start) {
      // Ease in log scale so the camera speed follows the visible change in scale.
      // A quintic Bézier with flat ends brings velocity and acceleration to zero.
      const u = clamp((t - 0.28) / (P.intro - 0.28 - 0.36))
      const z = u ** 3 * (10 + u * (-15 + 6 * u))
      const cam = first.cam.slice(),
        target = cam[2]
      const start = Math.min(target, Math.max(0.6, Math.min(1.62, target * 0.38)))
      if (u < 1) cam[2] = start * (target / start) ** z
      return { cam, active: null, local: 0, travel: 0, done: 0 }
    }
    const active = P.legs.find((l) => t < l.start + l.span)
    if (!active) return { cam: P.wide, active: null, local: 0, travel: 1, done: P.total }
    const local = clamp((t - active.start) / active.span),
      travel = clamp(
        (local - (active.mode === 'fly' ? 0.14 : (1 - active.travelSpan) / 2)) / active.travelSpan,
      )
    const previous = P.legs[active.i - 1] || active
    const zoom = previous.cam[2] * (active.cam[2] / previous.cam[2]) ** ease(local / 0.21)
    const cam = active.cam.slice()
    const push = Math.sin(Math.PI * travel) ** 2
    cam[2] = active.mode === 'fly' ? zoom * (1 + 0.044 * push) : zoom
    return { cam, active, local, travel, done: active.base + travelled(active, travel) }
  }
  function sceneAt(t, P, poster) {
    let cam = P.wide.slice(),
      active = null,
      local = 0,
      travel = 0,
      done = 0
    if (poster) return { cam, active, local, travel, done: P.total }
    if (P.home) return homeScene(t, P)
    const intro = scaled(P.wide, 0.95 + 0.08 * ease(t / P.intro))
    intro[3] = -0.04 + 0.04 * ease(t / P.intro)
    cam = intro
    for (const leg of P.legs) {
      const { start, span } = leg,
        q = (t - start) / span
      const to = scaled(leg.cam, 0.98 + 0.1 * ease(q))
      to[3] *= 1 - 0.9 * ease(q)
      to[4] += 0.13 * ease(q)
      const u = ease((t - start + 0.33) / 0.66)
      if (u > 0) {
        const pullback =
          1 +
          Math.sin(Math.PI * u) ** 2 *
            Math.min(1.35, (Math.hypot(cam[0] - to[0], cam[1] - to[1]) * Math.min(cam[2], to[2])) / 2600)
        cam = cam.map((v, i) => mix(v, to[i], u) / (i === 2 ? pullback : 1))
      }
      if (t >= start && q < 1) {
        active = leg
        local = q
        travel = clamp((q - 0.17) / 0.66)
        done = leg.base + travelled(leg, travel)
      } else if (q >= 1) done = leg.base + leg.dist
    }
    const final = ease((t - P.finish + 0.33) / 0.95)
    cam = cam.map((v, i) => mix(v, P.wide[i], final))
    return { cam, active, local, travel, done }
  }
  function drawRoutes(g, project, P, t, S, state, poster) {
    const { active, local, travel } = S,
      mode = state.style,
      light = themes[mode].light
    const wide = !active,
      allDone = t >= P.finish || poster,
      cover = t < P.intro || poster
    let labels = [],
      occupied = [],
      moving = null
    const legacy = poster || allDone ? 1 : P.home ? 0.78 : cover ? 0.48 : 0.26
    const line = (p, s, w, blur = 0) => {
      g.lineWidth = w
      g.strokeStyle = s
      if (blur) {
        g.shadowBlur = blur
        g.shadowColor = s
      }
      g.stroke(p)
      g.shadowBlur = 0
    }
    g.lineJoin = 'round'
    g.lineCap = 'round'
    for (const leg of P.legs) {
      const current = active === leg,
        showAll = (!P.home && cover) || allDone || t >= leg.start + leg.span
      if (!showAll && !current) continue
      const color = trackColor(leg.i, mode)
      const alpha = current
        ? P.home && leg.i === 0
          ? ease((t - P.intro) / 0.25)
          : 1
        : legacy * (cover && !poster ? 1 - ease((t - P.intro + 0.53) / 0.53) : 1)
      g.globalAlpha = alpha
      const arcs = routeArcs(leg, project)
      const dot = (k, opacity = 1) => {
        const p = leg.stops[k],
          xy = project(p.p)
        if (P.home && (k === 0 || k === leg.stops.length - 1)) return
        if (xy[0] < -40 || xy[0] > W + 40 || xy[1] < -40 || xy[1] > H + 40) return
        labels.push({
          name: p.n,
          xy,
          color,
          opacity: alpha * opacity,
          important: k === 0 || k === leg.stops.length - 1,
          current,
          priority: current ? 3 : k === leg.stops.length - 1 ? 2 : k === 0 ? 1 : 0,
        })
      }
      dot(0)
      for (let j = 0; j < leg.km.length; j++) {
        const f = current ? progress(leg, j, travel) : 1,
          arc = arcs[j]
        const trail = (end) => routeStroke(arc, end)
        if (
          current &&
          f < 1 &&
          (!P.home || travel >= leg.times[j]) &&
          !(leg.loop && j === 1 && leg.mode !== 'fly')
        ) {
          if (leg.roads) {
            const road = trail(1)
            line(road, '#fffbedbd', 20)
            line(road, '#283440da', 15)
            g.setLineDash([12, 13])
            line(road, '#fffbedda', 3)
            g.setLineDash([])
          } else {
            g.setLineDash([6, 17])
            line(trail(1), light ? '#0a324f80' : '#ffffff9c', 4)
            g.setLineDash([])
          }
        }
        if (f > 0 && !(leg.loop && j === 1 && leg.mode !== 'fly')) {
          const p = trail(f),
            w = P.home ? (current ? 10 : 6) : current ? 11 : 8
          if (leg.roads && current) {
            line(p, '#071726b0', 26)
            line(p, color, 21, 6)
            line(p, '#273241', 12)
            g.setLineDash([11, 13])
            line(p, '#fff9dc', 3)
            g.setLineDash([])
          } else {
            line(p, '#08132488', w + 5)
            line(p, color, w, mode === 1 ? 17 : 6)
            line(p, '#ffffff90', w * 0.22)
            if (leg.mode === 'train') {
              g.setLineDash([1, 13])
              line(p, '#132337b5', w * 0.72)
              g.setLineDash([])
            }
          }
        }
        if (current && travel > 0 && travel < 1 && travel >= leg.times[j] && travel < leg.times[j + 1]) {
          moving = [leg.mode, ...routePose(arcs, leg, j, travel), color, true]
        } else if (wide && state.showVehicle && (!moving || leg.km[j] > moving[6])) {
          moving = [leg.mode, ...arcPose(arc, 0.52), color, false, leg.km[j]]
        }
        if (f >= 0.999) dot(j + 1)
        else if (current) dot(j + 1, 0.56)
      }
      if (current && leg.loop && leg.roads?.[0].via && state.labels) {
        const { via, portion } = leg.roads[0]
        const [x, y] = roadPoint(arcs[0].points, portion)
        const side = leg.mode === 'car' ? 1 : -1
        const offset = side * 91
        g.save()
        g.globalAlpha = ease(local * 7) * ease((1 - local) * 7)
        g.lineWidth = 3
        g.strokeStyle = '#fffbef'
        g.shadowBlur = 5
        g.shadowColor = '#001222'
        g.beginPath()
        g.moveTo(x, y)
        g.lineTo(x, y + offset * 0.69)
        g.stroke()
        g.fillStyle = '#fffdf3'
        g.beginPath()
        g.arc(x, y, 6, 0, Math.PI * 2)
        g.fill()
        g.font = '800 31px Jakarta'
        g.textAlign = 'center'
        g.textBaseline = 'middle'
        g.fillText(via, x, y + offset)
        g.restore()
      }
    }
    g.globalAlpha = 1
    if (P.home) {
      const [x, y] = project(P.home.p),
        opening = cover && !poster
      const reveal = opening ? ease((t - 0.48) / 0.72) : 1
      const emphasis = opening ? ease((P.intro - t) / 0.48) : 0
      const r = (33 + 21 * emphasis) * (0.62 + 0.38 * reveal)
      g.save()
      g.translate(x, y)
      g.globalAlpha = reveal
      g.fillStyle = '#ef4b20'
      g.strokeStyle = 'white'
      g.lineWidth = 5
      g.shadowBlur = 14
      g.shadowColor = '#071627aa'
      g.beginPath()
      g.arc(0, 0, r, 0, Math.PI * 2)
      g.fill()
      g.stroke()
      g.shadowBlur = 0
      g.save()
      g.scale(r / 32, r / 32)
      g.fillStyle = 'white'
      g.fill(new Path2D('M-20 -2L0 -20L20 -2H16V16H5V2H-5V16H-16V-2Z'))
      g.restore()
      if (opening && state.labels) {
        g.globalAlpha = emphasis * ease((t - 0.96) / 0.55)
        g.fillStyle = '#071927'
        g.font = '800 42px Jakarta'
        g.textBaseline = 'middle'
        g.textAlign = 'center'
        const w = Math.min(760, g.measureText(P.home.n).width + 58)
        g.beginPath()
        g.roundRect(-w / 2, 75, w, 77, 22)
        g.fill()
        g.fillStyle = '#fff'
        g.fillText(P.home.n, 0, 112, w - 30)
      }
      g.restore()
      occupied.push([x - r - 6, y - r - 6, x + r + 6, y + r + 6])
    }
    labels.sort((a, b) => b.priority - a.priority)
    labels = labels.filter((p, i) => labels.findIndex((q) => q.name === p.name) === i)
    const intersects = (r, b) => r[0] < b[2] && r[2] > b[0] && r[1] < b[3] && r[3] > b[1]
    for (const {
      xy: [x, y],
      color,
      opacity,
      current,
    } of labels) {
      const big = current || wide
      g.globalAlpha = opacity
      g.fillStyle = light ? '#fff9e9' : '#0d1c26'
      g.strokeStyle = 'white'
      g.lineWidth = big ? 5 : 3
      g.beginPath()
      g.arc(x, y, big ? 13 : 8, 0, 7)
      g.fill()
      g.stroke()
      g.fillStyle = color
      g.beginPath()
      g.arc(x, y, big ? 7 : 5, 0, 7)
      g.fill()
      occupied.push([x - 16, y - 16, x + 16, y + 16])
    }
    if (wide && moving) {
      const [, x, y] = moving
      occupied.push([x - 62, y - 62, x + 62, y + 62])
    }
    for (const {
      xy: [x, y],
      name,
      opacity,
      current,
      important,
    } of labels) {
      if (
        (cover && !poster) ||
        (!wide && !current && !P.home) ||
        opacity < 0.07 ||
        (wide && !important && labels.length > 12) ||
        !state.labels
      )
        continue
      if (P.home && !current && Math.hypot(x - 540, y - 960) < 123) continue
      g.globalAlpha = opacity
      const size = wide || !current ? 35 : 43
      g.font = '800 ' + size + 'px Jakarta'
      const w = g.measureText(name).width + 30,
        h = size + 21
      let sign = x < 540 ? -1 : 1
      const away = y < 960 ? -1 : 1
      const offsets = P.home
        ? [
            [sign, 0],
            [0, away],
            [0, -away],
            [sign, away],
            [sign, -away],
            [-sign, away],
            [-sign, -away],
            [-sign, 0],
          ]
        : [
            [sign, 0],
            [-sign, 0],
            [0, -1],
            [0, 1],
            [sign, -1],
            [-sign, -1],
            [sign, 1],
            [-sign, 1],
          ]
      const boxes = offsets.map(([sx, sy]) => {
        const u = x + sx * (w / 2 + 22) - w / 2,
          v = y + sy * (h / 2 + 20) - h / 2
        return [u, v, u + w, v + h]
      })
      const rect = boxes.find(
        (r) =>
          r[0] > 25 &&
          r[2] < 1040 &&
          r[1] > (wide ? 451 : 453) &&
          r[3] < (wide ? 1426 : 1440) &&
          !occupied.some((o) => intersects(r, o)),
      )
      if (!rect) continue
      occupied.push(rect)
      const [u, v] = rect
      // Keep the label anchored to its stop while a vehicle passes over it.
      if (current && moving) {
        const [, mx, my] = moving
        const gap = Math.hypot(Math.max(0, u - mx, mx - u - w), Math.max(0, v - my, my - v - h))
        g.globalAlpha *= ease((gap - 46) / 50)
      }
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      if (current) {
        g.fillStyle = light ? '#fffaeeef' : '#071927df'
        g.beginPath()
        g.roundRect(u, v, w, h, 14)
        g.fill()
      } else {
        g.shadowColor = light ? '#fff9e7' : '#031522'
        g.shadowBlur = 9
        g.strokeStyle = light ? '#fffae9a8' : '#08192999'
        g.lineWidth = 6
        g.strokeText(name, u + w / 2, v + h / 2)
      }
      g.fillStyle = light ? '#0a2942' : '#fff'
      g.fillText(name, u + w / 2, v + h / 2)
      g.shadowBlur = 0
    }
    g.globalAlpha = 1
    if (moving) {
      g.globalAlpha = wide
        ? cover && !poster
          ? 0.92 * (1 - ease((t - P.intro + 0.53) / 0.53))
          : poster
            ? 1
            : ease((t - P.finish) / 0.37)
        : vehicleOpacity(active, travel)
      vehicle(g, ...moving)
      g.globalAlpha = 1
    }
  }
  function challenge(P) {
    const answer = Math.round(P.total)
    const gap = Math.max(1, Math.round(answer * 0.28))
    const pos = (answer + P.count) % 3
    const low = Math.max(1, answer - gap),
      high = answer + gap
    const options = [low === answer ? answer + 2 * gap : low, high]
    options.splice(pos, 0, answer)
    return { options, correct: 'ABC'[pos] }
  }
  // The YatraFlow logo for the video, copied from public/brand. The canvas
  // draws the paths itself, so no file has to load and export stays untainted.
  const brand = {
    width: 6522,
    height: 1744.7,
    top: -1014.7,
    mark: [-222.42, -1155.18, 23.4126],
    stems: ['M15 6C15 26 32 24 32 40', 'M49 6C49 26 32 24 32 40V46'],
    shift: 1583.99,
    words: [
      'M211 -274 4 -730H194L333 -405L307 -414H379L351 -405L474 -730H654L465 -274ZM247 0V-298H429V0Z M989.984375 0V-162H959.984375V-335Q959.984375 -373 942.484375 -391.5Q924.984375 -410 884.984375 -410Q865.984375 -410 828.984375 -409.0Q791.984375 -408 750.984375 -406.0Q709.984375 -404 675.984375 -402V-554Q699.984375 -556 732.984375 -558.0Q765.984375 -560 801.484375 -561.0Q836.984375 -562 866.984375 -562Q951.984375 -562 1011.484375 -537.0Q1070.984375 -512 1102.484375 -462.0Q1133.984375 -412 1133.984375 -335V0ZM814.984375 14Q756.984375 14 711.984375 -7.0Q666.984375 -28 641.484375 -67.5Q615.984375 -107 615.984375 -162Q615.984375 -224 648.984375 -262.5Q681.984375 -301 739.984375 -319.0Q797.984375 -337 872.984375 -337H979.984375V-243H872.984375Q835.984375 -243 815.984375 -224.5Q795.984375 -206 795.984375 -175Q795.984375 -145 815.984375 -126.5Q835.984375 -108 872.984375 -108Q896.984375 -108 915.484375 -116.5Q933.984375 -125 945.984375 -146.0Q957.984375 -167 959.984375 -204L1001.984375 -164Q996.984375 -107 974.484375 -67.5Q951.984375 -28 912.484375 -7.0Q872.984375 14 814.984375 14Z M1488.984375 8Q1398.984375 8 1345.484375 -14.0Q1291.984375 -36 1267.984375 -87.0Q1243.984375 -138 1243.984375 -225L1244.984375 -696H1412.984375L1411.984375 -220Q1411.984375 -183 1431.484375 -163.5Q1450.984375 -144 1487.984375 -144H1563.984375V8ZM1163.984375 -420V-552H1563.984375V-420Z M1631.984375 0V-552H1775.984375V-312H1773.984375Q1773.984375 -428 1822.484375 -494.0Q1870.984375 -560 1961.984375 -560H1983.984375V-404H1941.984375Q1880.984375 -404 1847.484375 -371.0Q1813.984375 -338 1813.984375 -276V0Z M2355.984375 0V-162H2325.984375V-335Q2325.984375 -373 2308.484375 -391.5Q2290.984375 -410 2250.984375 -410Q2231.984375 -410 2194.984375 -409.0Q2157.984375 -408 2116.984375 -406.0Q2075.984375 -404 2041.984375 -402V-554Q2065.984375 -556 2098.984375 -558.0Q2131.984375 -560 2167.484375 -561.0Q2202.984375 -562 2232.984375 -562Q2317.984375 -562 2377.484375 -537.0Q2436.984375 -512 2468.484375 -462.0Q2499.984375 -412 2499.984375 -335V0ZM2180.984375 14Q2122.984375 14 2077.984375 -7.0Q2032.984375 -28 2007.484375 -67.5Q1981.984375 -107 1981.984375 -162Q1981.984375 -224 2014.984375 -262.5Q2047.984375 -301 2105.984375 -319.0Q2163.984375 -337 2238.984375 -337H2345.984375V-243H2238.984375Q2201.984375 -243 2181.984375 -224.5Q2161.984375 -206 2161.984375 -175Q2161.984375 -145 2181.984375 -126.5Q2201.984375 -108 2238.984375 -108Q2262.984375 -108 2281.484375 -116.5Q2299.984375 -125 2311.984375 -146.0Q2323.984375 -167 2325.984375 -204L2367.984375 -164Q2362.984375 -107 2340.484375 -67.5Q2317.984375 -28 2278.484375 -7.0Q2238.984375 14 2180.984375 14Z',
      'M2599.984375 0V-730H2785.984375V0ZM2765.984375 -283V-435H3036.984375V-283ZM2765.984375 -578V-730H3047.984375V-578Z M3135.984375 0V-730H3317.984375V0ZM3073.984375 -598V-730H3317.984375V-598Z M3696.984375 20Q3623.984375 20 3566.984375 -2.0Q3509.984375 -24 3470.484375 -63.0Q3430.984375 -102 3410.484375 -153.0Q3389.984375 -204 3389.984375 -262V-286Q3389.984375 -346 3411.484375 -398.0Q3432.984375 -450 3472.984375 -489.0Q3512.984375 -528 3569.984375 -550.0Q3626.984375 -572 3696.984375 -572Q3767.984375 -572 3824.484375 -550.0Q3880.984375 -528 3920.984375 -489.0Q3960.984375 -450 3982.484375 -398.0Q4003.984375 -346 4003.984375 -286V-262Q4003.984375 -204 3983.484375 -153.0Q3962.984375 -102 3923.484375 -63.0Q3883.984375 -24 3826.984375 -2.0Q3769.984375 20 3696.984375 20ZM3696.984375 -132Q3738.984375 -132 3766.484375 -150.0Q3793.984375 -168 3807.984375 -200.5Q3821.984375 -233 3821.984375 -274Q3821.984375 -317 3807.484375 -349.5Q3792.984375 -382 3764.984375 -401.0Q3736.984375 -420 3696.984375 -420Q3656.984375 -420 3628.984375 -401.0Q3600.984375 -382 3586.484375 -349.5Q3571.984375 -317 3571.984375 -274Q3571.984375 -233 3585.984375 -200.5Q3599.984375 -168 3627.984375 -150.0Q3655.984375 -132 3696.984375 -132Z M4275.984375 0 4373.984375 -534H4563.984375L4675.984375 0H4537.984375L4421.984375 -530H4505.984375L4399.984375 0ZM4241.984375 0 4240.984375 -152H4350.984375L4351.984375 0ZM4152.984375 0 4007.984375 -552H4185.984375L4319.984375 0ZM4586.984375 0 4587.984375 -152H4697.984375L4696.984375 0ZM4630.984375 0 4751.984375 -552H4917.984375L4785.984375 0Z',
    ],
    light: ['#0B6B63', '#0D8D82', '#F59E2D', '#0B2545', '#0D8D82'],
    dark: ['#BFE3DD', '#FFFFFF', '#F5A94A', '#FFFFFF', '#BFE3DD'],
  }
  // "Made with" and the logo, centred on the video at height y.
  function credit(g, y, ink, onDark) {
    const h = 54,
      k = h / brand.height,
      gap = 16,
      colours = onDark ? brand.dark : brand.light
    g.save()
    g.font = '800 32px Jakarta'
    g.textAlign = 'left'
    g.textBaseline = 'middle'
    g.fillStyle = ink
    const lead = g.measureText('Made with').width,
      x = 540 - (lead + gap + brand.width * k) / 2
    g.fillText('Made with', x, y)
    // The capitals are 730 units tall. Their middle sits on y.
    g.translate(x + lead + gap, y + 365 * k)
    g.scale(k, k)
    g.save()
    g.translate(brand.mark[0], brand.mark[1])
    g.scale(brand.mark[2], brand.mark[2])
    g.lineWidth = 11
    brand.stems.forEach((d, i) => {
      g.strokeStyle = colours[i]
      g.stroke(new Path2D(d))
    })
    g.fillStyle = colours[2]
    g.beginPath()
    g.arc(32, 56, 5.5, 0, Math.PI * 2)
    g.fill()
    g.restore()
    g.translate(brand.shift, 0)
    brand.words.forEach((d, i) => {
      g.fillStyle = colours[3 + i]
      g.fill(new Path2D(d))
    })
    g.restore()
  }
  function paint(g, P, t, state, poster = false, quiz = false, thumbnail = false) {
    const S = sceneAt(t, P, poster),
      { active, local, done } = S
    const theme = themes[state.style],
      { light, fg, accent, base } = theme
    const k = g.canvas.width / W
    g.save()
    g.setTransform(k, 0, 0, k, 0, 0)
    const proj = (P.world ? worldTerrain : terrain)(g, S.cam, state.style, !!P.home)
    gradeMap(g, theme)
    const wash = g.createLinearGradient(0, 0, 0, H)
    for (const [p, a] of [
      [0, 0.94],
      [0.13, 0.7],
      [0.33, 0.1],
      [0.6, 0.06],
      [0.73, 0.3],
      [0.86, 0.89],
      [1, 1],
    ])
      wash.addColorStop(p, shade(base, a))
    g.fillStyle = wash
    g.fillRect(0, 0, W, H)
    const vignette = g.createRadialGradient(540, 898, 202, 540, 898, 1050)
    vignette.addColorStop(0, shade(base, 0))
    vignette.addColorStop(1, shade(base, 0.32))
    g.fillStyle = vignette
    g.fillRect(0, 0, W, H)
    decorateMap(g, theme)
    drawRoutes(g, proj, P, t, S, state, poster)
    if (thumbnail) {
      g.restore()
      return
    }
    const label = (s, y, font, fill = fg, tracking = 0, width = 914, x = 540) => {
      g.font =
        theme.face && font.endsWith(' Poster')
          ? font.replace('400 ', '850 ').replace('Poster', theme.face)
          : font
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillStyle = fill
      g.letterSpacing = tracking + 'px'
      if (theme.name === 'Pop' && font.endsWith(' Poster')) {
        g.save()
        g.lineJoin = 'round'
        g.lineWidth = 19
        g.strokeStyle = '#192444'
        g.strokeText(s, x, y + 9, width)
        g.lineWidth = 10
        g.strokeStyle = '#fffdf0'
        g.strokeText(s, x, y, width)
        g.restore()
      }
      g.fillText(s, x, y, width)
      g.letterSpacing = '0px'
    }
    const thin = (s, y, size = 32, fill = fg, track = 5, width = 920, x = 540) =>
      label(s, y, '800 ' + size + 'px Jakarta', fill, track, width, x)
    const opener = t < P.intro && !poster
    if (opener) {
      const alpha = ease((P.intro - t) / 0.45)
      g.save()
      g.globalAlpha = alpha
      if (state.image) {
        g.save()
        g.globalAlpha = ease((2.35 - t) / 0.45)
        const im = state.image,
          scale = Math.max(W / im.width, H / im.height) * (1 + t * 0.028)
        g.drawImage(
          im,
          (W - im.width * scale) / 2,
          (H - im.height * scale) / 2,
          im.width * scale,
          im.height * scale,
        )
        const d = g.createLinearGradient(0, 0, 0, H)
        d.addColorStop(0, '#0612227f')
        d.addColorStop(0.33, '#06122237')
        d.addColorStop(0.76, '#061222ce')
        d.addColorStop(1, '#061222f8')
        g.fillStyle = d
        g.fillRect(0, 0, W, H)
        g.restore()
      } else {
        g.fillStyle = shade(base, P.home ? 0.08 : 0.22)
        g.fillRect(0, 0, W, H)
      }
      const bright = state.image ? '#fffef7' : fg,
        pop = state.image ? '#ffc654' : accent
      thin('MY TRAVEL DIARY   /   ' + state.year, P.home && !state.image ? 157 : 217, 32, bright, 6)
      const cut = state.image ? 1200 : P.home ? 403 : 730
      const lines = wrap(state.hook || 'Where did all my weekends go?', 16)
      g.shadowBlur = 18
      g.shadowColor = state.image ? '#081a27ac' : shade(base, 0.72)
      lines.forEach((s, i) => {
        g.globalAlpha = alpha * (i ? out((t - i * 0.09) * 3.7) : 1)
        label(
          s.toUpperCase(),
          cut + (i - (lines.length - 1) / 2) * 149 + 40 * (1 - out(t * 2.6)),
          '400 136px Poster',
          i === lines.length - 1 ? pop : bright,
          1,
          925,
        )
      })
      g.globalAlpha = alpha * out((t - 0.58) * 2.3)
      label(state.kicker || 'I mapped every trip.', state.image ? 1550 : 1500, '700 92px Pen', bright, 0, 910)
      g.restore()
    }
    if (active && !poster) {
      const { i, month, name, stops, mode } = active,
        alpha = out(local * 8) * ease((1 - local) * 9)
      g.save()
      g.globalAlpha = alpha
      const color = trackColor(i, state.style)
      thin(
        month.toUpperCase() + '     /     TRIP ' + pad(i + 1) + ' OF ' + pad(P.legs.length),
        183,
        32,
        fg,
        5,
      )
      label(name.toUpperCase(), 297 + (1 - out(local * 6)) * 48, '400 124px Poster', fg, 1, 916)
      const route =
        stops.length > 4
          ? stops[0].n + '  →  ' + stops.at(-1).n + '   /   ' + (stops.length - 1) + ' legs'
          : stops.map((p) => p.n).join('  →  ')
      label(route, 409, '700 41px Jakarta', fg, 0, 895)
      const bw = 820 / P.legs.length
      for (const a of P.legs) {
        g.fillStyle = shade(fg, 0.25)
        g.beginPath()
        g.roundRect(130 + bw * a.i, 1465, bw - 10, 9, 5)
        g.fill()
        let f = a.i < i ? 1 : a.i === i ? local : 0
        if (f) {
          g.fillStyle = trackColor(a.i, state.style)
          g.beginPath()
          g.roundRect(130 + bw * a.i, 1465, (bw - 10) * f, 9, 5)
          g.fill()
        }
      }
      label(fmt(done) + ' KM', 1590, '400 143px Poster', fg, 2)
      thin(
        'BY ' + modes[mode][2] + '   /   ' + fmt(active.dist) + ' KM THIS TRIP',
        1718,
        29,
        light ? fg : color,
        4,
      )
      g.restore()
    }
    if (quiz) {
      const { options } = challenge(P)
      label('GUESS MY KM', 223, '400 151px Poster', fg, 2, 902)
      g.save()
      g.translate(540, 368)
      g.rotate(-0.07)
      label('How far did I go?', 0, '700 111px Pen', accent, 0, 890, 0)
      g.restore()
      thin(
        P.legs.length +
          (P.legs.length === 1 ? ' TRIP' : ' TRIPS') +
          '   /   ' +
          P.count +
          ' PLACES   /   ' +
          state.year,
        1464,
        29,
        fg,
        4,
      )
      options.forEach((n, i) => {
        const x = 230 + i * 310
        g.fillStyle = shade(fg, 0.97)
        g.beginPath()
        g.roundRect(x - 143, 1519, 286, 119, 25)
        g.fill()
        label('ABC'[i] + '    ' + fmt(n), 1580, '800 47px Jakarta', base, 0, 246, x)
      })
      label('Reply with A, B or C', 1711, '700 59px Pen', accent, 0, 870)
    } else if (poster || t >= P.finish) {
      let a = poster ? 1 : out((t - P.finish) * 2.5)
      g.save()
      g.globalAlpha = a
      const y = poster ? 0 : (1 - a) * -45
      g.shadowColor = shade(base, 0.45)
      g.shadowBlur = 22
      label('MY ' + state.year, 237 + y, '400 202px Poster', fg, 3, 876)
      g.save()
      g.translate(540, 385 + y)
      g.rotate(-0.096)
      label(state.script || 'in trips', 0, '700 143px Pen', accent, 0, 855, 0)
      g.restore()
      g.shadowBlur = 0
      const flights = P.flights
      label(fmt(P.total) + ' KM', 1552 + (1 - a) * 58, '400 170px Poster', fg, 2, 898)
      const stats = [
        P.legs.length + (P.legs.length === 1 ? ' TRIP' : ' TRIPS'),
        P.count + ' PLACES',
        flights
          ? flights + (flights === 1 ? ' FLIGHT' : ' FLIGHTS')
          : new Set(P.legs.map((l) => l.month)).size +
            (new Set(P.legs.map((l) => l.month)).size === 1 ? ' MONTH' : ' MONTHS'),
      ]
      if (P.home && state.labels) stats[2] = 'HOME · ' + P.home.n.toUpperCase()
      thin(stats.join('   /   '), 1706, 34, accent, 4, 890)
      g.restore()
    }
    const onPhoto = opener && !!state.image
    credit(g, 1800, onPhoto ? '#fffdf4' : fg, onPhoto || !light)
    if (!opener || !state.image) {
      const source = P.legs.some((leg) => leg.roads?.some((road) => road.via))
        ? '  ·  © OpenStreetMap contributors'
        : ''
      label(
        'Mapzen  ·  USGS  ·  NOAA  ·  GeoNames' + source,
        1876,
        '600 19px Jakarta',
        shade(fg, 0.76),
        0.5,
        944,
      )
    }
    g.restore()
  }
  function wrap(s, target) {
    const words = s.trim().split(/\s+/),
      lines = []
    for (const word of words) {
      if (!lines.length || (lines.at(-1).length + 1 + word.length > target && lines.length < 3))
        lines.push(word)
      else lines[lines.length - 1] += ' ' + word
    }
    return lines
  }

  const svg = (key) =>
    '<svg aria-hidden="true" class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' +
    iconSet[key] +
    '</svg>'
  document.querySelectorAll('[data-i]').forEach((el) => (el.outerHTML = svg(el.dataset.i)))
  const esc = (s) =>
    String(s).replace(
      /[<>&"']/g,
      (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c],
    )
  const sample = `Jan | Temple trails | Hyderabad > Shirdi > Hyderabad | car
Feb | The orange city | Hyderabad > Nagpur > Hyderabad | train
Mar | Beach days | Hyderabad > Goa > Hyderabad | fly
Jul | A ride to the ruins | Hyderabad > Hampi > Hyderabad | bike
Aug | Along the Marina | Hyderabad > Chennai > Hyderabad | train
Sep | Island escape | Hyderabad > Colombo > Hyderabad | fly
Oct | Himalayan skies | Hyderabad > Kathmandu > Hyderabad | fly
Nov | Desert lights | Hyderabad > Dubai (AE) > Hyderabad | fly
Dec | Night markets | Hyderabad > Bangkok (TH) > Hyderabad | fly`
  const original = `Jan | Goa by road | Mumbai > Ratnagiri > Goa
Mar | Rajasthan | Delhi > Jaipur > Jodhpur > Udaipur
Jun | Ladakh | Manali > Keylong > Leh > Pangong
Aug | Coorg | Bengaluru > Mysuru > Coorg
Oct | Meghalaya | Guwahati > Shillong > Dawki
Dec | Andaman | Chennai > Port Blair > Havelock | fly`
  const hooks = [
    ['Where did all my weekends go?', 'I mapped every trip.'],
    ['Itna bhi nahi ghooma…', 'Phir maine map dekha.'],
    ['Guess how far I went.', 'Wait for the last stop.'],
  ]
  function makeTrip(month, name, names, mode) {
    const stops = resolveNames(names)
    if (stops.length < 2 || stops.length > 12) throw Error('Choose 2 to 12 stops per trip.')
    if (stops.some((p, i) => i && hav(p.ll, stops[i - 1].ll) < 0.001))
      throw Error('Consecutive stops must be different places.')
    const idx = months.findIndex((m) => m.toLowerCase() === month.trim().slice(0, 3).toLowerCase())
    if (idx < 0) throw Error('Choose a month from Jan to Dec.')
    if (!Object.hasOwn(modes, mode)) throw Error('Use fly, train, car or bike for the travel mode.')
    if (name.trim().length > 35) throw Error('Shorten the trip name to 35 characters.')
    return { month: months[idx], name: name.trim() || stops.at(-1).n.slice(0, 35), stops, mode }
  }
  const stopsIn = (route) => route.split(/(?:->|→|>|,)/).map((s) => s.trim())
  // Every place named in a pasted list, for the search that runs before parse.
  function routeNames(txt) {
    const lines = txt
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
    if (lines.length > 12) return []
    return lines.flatMap((line) => {
      const cols = line.split('|').map((s) => s.trim())
      return stopsIn((cols.length === 1 ? cols[0] : cols.length === 2 ? cols[1] : cols[2]) || '')
    })
  }
  function parse(txt) {
    let lines = txt
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
    if (lines.length > 1 && lines.every((s) => !/[|>,→]/.test(s))) lines = [lines.join(' > ')]
    if (!lines.length || lines.length > 12) throw Error('Use one line per trip, up to 12 trips.')
    return lines.map((line, i) => {
      try {
        const cols = line.split('|').map((s) => s.trim())
        if (cols.length > 4) throw Error('Use Month | Name | From > To | Mode.')
        const simple = cols.length === 1
        const [month, name, route, via] = simple
          ? [months[i], '', cols[0], 'car']
          : cols.length === 2
            ? [cols[0], '', cols[1], 'car']
            : cols
        const mode = (via || 'car').toLowerCase()
        return makeTrip(
          month,
          name,
          stopsIn(route),
          {
            flight: 'fly',
            plane: 'fly',
            air: 'fly',
            rail: 'train',
            road: 'car',
            drive: 'car',
            motorbike: 'bike',
            motorcycle: 'bike',
          }[mode] || mode,
        )
      } catch (e) {
        if (e.ambiguous) throw e
        throw Error('Line ' + (i + 1) + ' · ' + e.message)
      }
    })
  }
  const speeds = [0.7, 1.14, 1.35]
  const state = {
    trips: parse(sample),
    style: 0,
    year: '2026',
    script: 'in trips',
    hook: hooks[0][0],
    kicker: hooks[0][1],
    pace: speeds[1],
    labels: true,
    showVehicle: true,
    image: null,
  }
  let demo = true,
    ready = false,
    playing = false,
    now = 0,
    raf = 0,
    poster = true,
    P = planReel(state),
    frameTime = 0,
    busy = false,
    undoData = null,
    toastTime,
    previousURL = '',
    tab = 0
  const view = $('view'),
    g = view.getContext('2d', { alpha: false }),
    dlg = $('modal')
  function toast(text) {
    clearTimeout(toastTime)
    $('toast').textContent = text
    toastTime = setTimeout(() => ($('toast').textContent = ''), 3200)
  }
  function stamp(t) {
    return Math.floor(t / 60) + ':' + pad(Math.floor(t % 60))
  }
  function render() {
    if (!ready) return
    paint(g, P, now, state, poster)
    $('timer').textContent = stamp(now) + ' / ' + stamp(P.duration)
    $('seek').max = P.duration
    $('seek').value = now
    $('seek').style.setProperty('--pct', (now / P.duration) * 100 + '%')
    $('frameLabel').textContent = poster
      ? 'Cover preview'
      : now < P.intro
        ? 'Opening shot'
        : now >= P.finish
          ? 'Final map'
          : 'Trip ' + (P.legs.findIndex((l) => now < l.start + l.span) + 1) + ' of ' + P.legs.length
  }
  function playback(isOn) {
    playing = isOn
    cancelAnimationFrame(raf)
    $('play').innerHTML = svg(playing ? 'pause' : 'play')
    $('play').title = playing ? 'Pause reel' : 'Play reel'
    $('play').ariaLabel = $('play').title
    if (isOn) {
      if (now >= P.duration - 0.02 || poster) now = 0
      poster = false
      frameTime = performance.now() - now * 1000
      const tick = (time) => {
        now = clamp((time - frameTime) / 1000 / P.duration) * P.duration
        render()
        if (now >= P.duration) playback(false)
        else raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
    }
  }
  function still(t = 0, cover = true) {
    playback(false)
    poster = cover
    now = t
    render()
  }
  function rebuild() {
    P = planReel(state)
    rows()
    still()
    if (tab === 2) styleChoices()
  }
  function show(id, visible = true) {
    $(id).hidden = !visible
  }
  function rows() {
    $('tripTitle').innerHTML = (demo ? 'Sample trips' : 'Your trips') + ' <span>' + P.legs.length + '</span>'
    $('rows').innerHTML = P.legs
      .map(
        (l, i) =>
          '<button class="trip" data-trip="' +
          i +
          '" aria-label="Edit ' +
          esc(l.name) +
          '"><span class="stub" style="--tag:' +
          trackColor(i, state.style) +
          '">' +
          l.month.toUpperCase() +
          '</span><span class="details"><b>' +
          esc(l.name) +
          '</b><small>' +
          l.stops.map((p) => esc(p.n)).join(' → ') +
          '</small></span><span class="vehicle" title="' +
          modes[l.mode][0] +
          '">' +
          svg(modes[l.mode][1]) +
          '</span>' +
          svg('chevron-right') +
          '</button>',
      )
      .join('')
    $('add').disabled = state.trips.length >= 12
    $('sample').innerHTML = demo
      ? '<span>' +
        P.count +
        ' places · ' +
        fmt(P.total) +
        ' km</span><button class="link" id="guess">Get Story quiz ' +
        svg('arrow-up-right') +
        '</button>'
      : '<span>' +
        P.count +
        ' places · ' +
        fmt(P.total) +
        ' km</span>' +
        (undoData ? '<button class="link" id="undo">' + svg('undo-2') + 'Undo</button>' : '')
    show('mine', demo)
    if (demo) $('mine').onclick = () => edit(-1, true)
    if (demo) $('guess').onclick = kit
    else if (undoData)
      $('undo').onclick = () => {
        state.trips = undoData.trips
        demo = undoData.demo
        undoData = null
        rebuild()
      }
  }
  function update(trips) {
    undoData = { trips: state.trips, demo }
    state.trips = trips
    demo = false
    dlg.close()
    rebuild()
  }
  function modal(title, body, closable = true) {
    playback(false)
    $('box').innerHTML =
      '<div class="pair"><h2 id="dialogtitle">' +
      title +
      '</h2>' +
      (closable ? '<button id="close" aria-label="Close" class="square">' + svg('x') + '</button>' : '') +
      '</div>' +
      body
    dlg.setAttribute('aria-labelledby', 'dialogtitle')
    if (!dlg.open) dlg.showModal()
    dlg.scrollTop = 0
    if (closable) $('close').onclick = () => dlg.close()
  }
  dlg.addEventListener('cancel', (e) => {
    if (busy) e.preventDefault()
  })
  function error(e) {
    $('err').textContent = e.message || String(e)
    $('err').scrollIntoView({ block: 'nearest' })
  }
  function edit(i = -1, replace = false) {
    chosenPlaces.clear()
    const prev = state.trips[i],
      fresh = !prev
    const month = prev
      ? prev.month
      : months[replace ? 0 : Math.min(11, months.indexOf(state.trips.at(-1).month) + 1)]
    let mode = prev?.mode || 'car',
      stops = prev ? prev.stops.map(where) : ['', '']
    modal(
      fresh ? (replace ? 'Start a new map' : 'Add a trip') : 'Edit trip',
      (replace
        ? '<p>Saving this trip replaces the current list. You can undo it before your next edit.</p>'
        : demo
          ? '<p>Editing the sample keeps the other trips. Choose “Start fresh” to replace them all.</p>'
          : '') +
        '<form id="tripform"><div class="fields"><label>Month<select id="month">' +
        months.map((m) => '<option ' + (m === month ? 'selected' : '') + '>' + m + '</option>').join('') +
        '</select></label><label>Trip name<input maxlength="35" id="name" value="' +
        esc(prev?.name || '') +
        '" placeholder="e.g. Monsoon escape"></label></div>' +
        '<div class="fieldname">How did you travel?</div><div class="choices modes">' +
        Object.keys(modes)
          .map(
            (k) =>
              '<button type="button" data-mode="' +
              k +
              '" aria-pressed="' +
              (k === mode) +
              '">' +
              svg(modes[k][1]) +
              modes[k][0] +
              '</button>',
          )
          .join('') +
        '</div>' +
        '<div class="fieldname">Stops in travel order</div><small>Type a city, town or landmark, then choose it from the list. For a custom point, type Name @latitude:longitude.</small><div id="stops"></div>' +
        '<div class="pair"><button type="button" class="link" id="stopAdd">' +
        svg('plus') +
        'Add stop</button><button type="button" class="link" id="home">' +
        svg('repeat-2') +
        'Return to start</button></div>' +
        '<div id="err" role="alert"></div><button class="primary wide" type="submit">' +
        svg('check') +
        (fresh ? 'Add trip' : 'Save changes') +
        '</button></form>' +
        (fresh
          ? ''
          : '<div class="pair" style="margin-top:12px"><button id="earlier" ' +
            (i === 0 ? 'disabled' : '') +
            ' class="bare sm">' +
            svg('arrow-up') +
            'Earlier</button><button id="later" ' +
            (i === state.trips.length - 1 ? 'disabled' : '') +
            ' class="bare sm">' +
            svg('arrow-down') +
            'Later</button><button id="delete" class="bare sm danger" ' +
            (state.trips.length < 2 ? 'disabled' : '') +
            '>' +
            svg('trash-2') +
            'Delete</button></div>'),
    )
    document.querySelectorAll('[data-mode]').forEach(
      (b) =>
        (b.onclick = () => {
          mode = b.dataset.mode
          document.querySelectorAll('[data-mode]').forEach((x) => x.setAttribute('aria-pressed', x === b))
        }),
    )
    closeSuggestions()
    const saveStops = () => {
      stops = Array.from($('stops').querySelectorAll('input'), (j) => j.value)
    }
    function drawStops() {
      $('stops').innerHTML = stops
        .map(
          (s, j) =>
            '<div class="stop"><span>' +
            pad(j + 1) +
            '</span><input required role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="placeList" autocomplete="off" aria-label="Stop ' +
            (j + 1) +
            '" placeholder="' +
            (j === 0 ? 'Starting place' : 'Next place') +
            '" maxlength="125" value="' +
            esc(s) +
            '"><button aria-label="Move stop ' +
            (j + 1) +
            ' up" class="square" type="button" data-up="' +
            j +
            '" ' +
            (!j ? 'disabled' : '') +
            '>' +
            svg('arrow-up') +
            '</button><button aria-label="Remove stop ' +
            (j + 1) +
            '" class="square" type="button" data-remove="' +
            j +
            '" ' +
            (stops.length <= 2 ? 'disabled' : '') +
            '>' +
            svg('x') +
            '</button></div>',
        )
        .join('')
      $('stopAdd').disabled = $('home').disabled = stops.length >= 12
      document.querySelectorAll('[data-up]').forEach(
        (b) =>
          (b.onclick = () => {
            saveStops()
            const j = +b.dataset.up
            ;[stops[j], stops[j - 1]] = [stops[j - 1], stops[j]]
            drawStops()
          }),
      )
      document.querySelectorAll('[data-remove]').forEach(
        (b) =>
          (b.onclick = () => {
            saveStops()
            stops.splice(+b.dataset.remove, 1)
            drawStops()
          }),
      )
    }
    $('stops').oninput = (e) => suggest(e.target)
    $('stops').onkeydown = suggestKeys
    $('stops').onfocusout = closeSuggestions
    drawStops()
    $('stopAdd').onclick = () => {
      saveStops()
      stops.push('')
      drawStops()
      $('stops').querySelector('.stop:last-child input').focus()
    }
    $('home').onclick = () => {
      saveStops()
      if (!matchesFor(stops[0]).length) {
        error('Choose a starting place first.')
        return
      }
      if (norm(stops[0]) !== norm(stops.at(-1))) {
        stops.push(stops[0])
        drawStops()
      }
    }
    let saving = false
    async function save(delta) {
      if (saving) return
      closeSuggestions()
      saveStops()
      const form = $('tripform'),
        submit = form.querySelector('[type="submit"]')
      saving = true
      submit.disabled = true
      try {
        await lookUp(stops)
        // The dialog can close or change while a name is searched.
        if (!form.isConnected || !dlg.open) return
        if ($('name').value.includes('|')) throw Error('Remove the | separator from the trip name.')
        let trip = makeTrip($('month').value, $('name').value, stops, mode)
        const trips = replace ? [] : state.trips.slice()
        if (fresh) trips.push(trip)
        else {
          trips.splice(i, 1)
          trips.splice(i + delta, 0, trip)
        }
        update(trips)
      } catch (e) {
        if (!askRegions(e, () => save(delta))) error(e)
      } finally {
        saving = false
        submit.disabled = false
      }
    }
    $('tripform').onsubmit = (e) => {
      e.preventDefault()
      save(0)
    }
    if (prev) {
      $('earlier').onclick = () => save(-1)
      $('later').onclick = () => save(1)
      $('delete').onclick = () => update(state.trips.filter((_, j) => j !== i))
    }
  }
  function paste() {
    chosenPlaces.clear()
    modal(
      'Paste your trips',
      '<p>Paste one place per line for a single trip. For several trips, put one route per line. The default is a drive starting in January.</p>' +
        '<label>Routes<textarea rows="5" spellcheck="false" id="input" placeholder="Mumbai > Dubai > Paris&#10;Mar | Island trip | Chennai > Port Blair | fly"></textarea></label>' +
        '<small>Use &gt;, a comma or → between places. Modes include car, train, bike and fly.</small><div class="pair"><button class="link" id="current">Use current list</button><button class="link" id="six">Original six trips</button></div>' +
        '<small>' +
        (catalogueReady
          ? fmt(cityCount) +
            ' built-in city records. Other names are searched online. Use Paris (France) for a specific country.'
          : 'Regional list available. Other names are searched online.') +
        '</small><details><summary>Popular places and custom points</summary><p>Enter any stop as Name @latitude:longitude, for example Beach @15.49:73.83. Use a colon between coordinates.</p><p>' +
        PLACES.map((p) => p.n)
          .sort()
          .join(', ') +
        '</p></details><div id="err" role="alert"></div><button class="primary wide" id="import">Replace trips ' +
        svg('arrow-right') +
        '</button>',
    )
    $('current').onclick = () => {
      $('input').value = state.trips
        .map((l) => [l.month, l.name, l.stops.map(where).join(' > '), l.mode].join(' | '))
        .join('\n')
    }
    $('six').onclick = () => {
      $('input').value = original
    }
    $('import').onclick = async () => {
      const button = $('import'),
        box = $('input'),
        text = box.value
      button.disabled = true
      $('err').textContent = 'Finding places…'
      try {
        await lookUp(routeNames(text))
        if (!box.isConnected || !dlg.open) return
        $('err').textContent = ''
        update(parse(text))
      } catch (e) {
        if (!askRegions(e, () => $('import').click())) error(e)
      } finally {
        button.disabled = false
      }
    }
  }
  function select(k) {
    tab = k
    ;['trips', 'story', 'style'].forEach((id, i) => show(id, k === i))
    document
      .querySelectorAll('[data-tab]')
      .forEach((b) => b.setAttribute('aria-pressed', +b.dataset.tab === k))
    if (k === 2) {
      if (!playing && now < P.intro) still()
      styleChoices()
    } else if (k === 1) still(1.52, false)
    else still()
  }
  let styleBag = [],
    styleHistory = []
  function chooseStyle(next, remember = true) {
    if (next === state.style) return
    if (remember) {
      styleHistory.push(state.style)
      if (styleHistory.length > 40) styleHistory.shift()
    }
    state.style = next
    $('undoStyle').disabled = !styleHistory.length
    $('styleStatus').textContent = themes[next].name + ' selected'
    document
      .querySelectorAll('[data-style]')
      .forEach((el) => el.setAttribute('aria-pressed', +el.dataset.style === next))
    rows()
    render()
  }
  $('shuffle').onclick = () => {
    if (!styleBag.length) styleBag = themes.map((_, i) => i).filter((i) => i !== state.style)
    const pick = Math.floor(Math.random() * styleBag.length)
    chooseStyle(styleBag.splice(pick, 1)[0])
  }
  $('undoStyle').onclick = () => {
    if (styleHistory.length) {
      styleBag = []
      chooseStyle(styleHistory.pop(), false)
    }
  }
  $('styles').onclick = (e) => {
    const b = e.target.closest('[data-style]')
    if (b) {
      styleBag = []
      chooseStyle(+b.dataset.style)
    }
  }
  function styleChoices() {
    $('styles').innerHTML = themes
      .map(
        (s, i) =>
          '<button data-style="' +
          i +
          '" aria-pressed="' +
          (i === state.style) +
          '"><span class="swatch" style="--tint:' +
          s.base +
          '"><canvas aria-hidden="true" width="180" height="320" id="thumb' +
          i +
          '"></canvas>' +
          svg('check') +
          '</span>' +
          s.name +
          '</button>',
      )
      .join('')
    $('pace').innerHTML = ['Quick', 'Classic', 'Slow']
      .map(
        (s, i) =>
          '<button data-pace="' +
          speeds[i] +
          '" aria-pressed="' +
          (state.pace === speeds[i]) +
          '">' +
          s +
          '</button>',
      )
      .join('')
    if (ready)
      themes.forEach((s, i) =>
        paint($('thumb' + i).getContext('2d'), P, 0, { ...state, style: i }, true, false, true),
      )
    document.querySelectorAll('[data-pace]').forEach(
      (b) =>
        (b.onclick = () => {
          state.pace = +b.dataset.pace
          rebuild()
        }),
    )
  }

  function expand() {
    const on = $('studio').classList.toggle('expanded')
    $('big').innerHTML = svg(on ? 'minimize-2' : 'maximize-2')
    $('big').ariaLabel = $('big').title = on ? 'Shrink preview' : 'Expand preview'
    view.width = on ? 900 : 594
    view.height = on ? 1600 : 1056
    render()
  }
  $('play').onclick = view.onclick = () => {
    if (ready) playback(!playing)
  }
  $('seek').oninput = (e) => still(+e.target.value, false)
  $('big').onclick = expand
  document.addEventListener('keydown', (e) => {
    if (dlg.open) return
    if (e.key === 'Escape' && $('studio').classList.contains('expanded')) expand()
    if (e.code === 'Space' && !e.target.closest('input,button,select,textarea,summary,a')) {
      e.preventDefault()
      $('play').click()
    }
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && playing) playback(false)
  })
  $('rows').onclick = (e) => {
    const b = e.target.closest('[data-trip]')
    if (b) edit(+b.dataset.trip)
  }
  $('paste').onclick = paste
  $('add').onclick = () => edit()
  $('tabs').onclick = (e) => {
    const b = e.target.closest('[data-tab]')
    if (b) select(+b.dataset.tab)
  }
  $('watchIntro').onclick = () => {
    still(0, false)
    playback(true)
  }
  $('seeEnd').onclick = () => still()
  for (const key of ['hook', 'kicker', 'year', 'script']) {
    const el = $(key)
    el.value = state[key]
    el.oninput = () => {
      if (key === 'year' && !/^(19|20)\d\d$/.test(el.value)) return
      state[key] = el.value
      const start = ['hook', 'kicker'].includes(key)
      still(start ? 1.52 : 0, !start)
    }
    if (key === 'year') el.onblur = () => (el.value = state.year)
  }
  $('presets').onclick = (e) => {
    if (e.target.dataset.hook != null) {
      const [a, b] = hooks[+e.target.dataset.hook]
      $('hook').value = state.hook = a
      $('kicker').value = state.kicker = b
      still(1.52, false)
    }
  }
  for (const key of ['labels', 'showVehicle'])
    $(key).onchange = (e) => {
      state[key] = e.target.checked
      rebuild()
    }
  $('photo').onclick = () => $('upload').click()
  const photoEmpty = $('photo').innerHTML
  $('removePhoto').onclick = () => {
    state.image = null
    show('removePhoto', false)
    $('photo').innerHTML = photoEmpty
    still(1.52, false)
  }
  $('upload').onchange = async (e) => {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    if (file.size > 30000000 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
      return toast('Choose a JPEG, PNG or WebP up to 30 MB.')
    const url = URL.createObjectURL(file),
      image = new Image()
    try {
      image.src = url
      await image.decode()
      state.image = image
      $('photo').innerHTML =
        '<span>Change opening photo<small>Centre crop · stored in this tab only</small></span>'
      $('photo').prepend(image)
      show('removePhoto')
      still(1.52, false)
    } catch {
      toast('Could not read that photo. Try a JPEG or PNG.')
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  // Deterministic H.264 encoding, with a real-time recorder for older browsers.
  function download(blob, name) {
    const url = URL.createObjectURL(blob),
      a = document.createElement('a')
    a.href = url
    a.download = name
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 90000)
  }
  function fullCanvas() {
    const c = document.createElement('canvas')
    c.width = W
    c.height = H
    return c
  }
  function getCover(quiz = false) {
    quiz = quiz === true
    if (!ready) return
    const c = fullCanvas()
    paint(c.getContext('2d'), P, 0, state, true, quiz)
    c.toBlob((blob) => {
      if (blob) download(blob, 'Triproll-' + state.year + (quiz ? '-guess.png' : '-cover.png'))
      else toast('Image could not be saved.')
    }, 'image/png')
  }
  $('getCover').onclick = getCover
  $('how').onclick = () =>
    modal(
      'Make your travel reel',
      '<ol><li><b>Build the map.</b> Tap “Start fresh” on the sample or paste your travel list. Give each trip a month, a name and a way to travel. Split a trip where the transport changes.</li><li><b>Make it yours.</b> In Story, choose an opening line or add a portrait photo. In Style, pick a look or tap Shuffle. Use the back arrow to return to the previous look.</li><li><b>Check the reveal.</b> Press play or drag the timeline. The final frame doubles as a cover.</li><li><b>Export and post.</b> Save your silent vertical video. Add a sound you have rights to in your social app, then select the matching cover.</li></ol><p>Keep the tab open while editing. Your project stays in memory until you close or reload it.</p><button class="primary wide" id="start">' +
        (demo ? 'Start with my trips' : 'Add another trip') +
        ' ' +
        svg('arrow-right') +
        '</button>',
    )
  $('how').setAttribute('aria-label', 'How it works')
  $('credits').onclick = () =>
    modal(
      'About this map',
      '<p>The Shirdi and Hampi roads from Hyderabad use simplified driving routes and estimated distances from <a href="https://routing.openstreetmap.de/" target="_blank" rel="noopener">OSRM</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors, ODbL</a>. The return uses the same path in reverse. Other roads are illustrations. Other distances use the great-circle distance between stops. These maps are for storytelling only.</p><p>Each row counts as one trip. Places count once by their coordinates. Each pair of stops in flight mode counts as one flight. Regional names use representative points.</p><p>India and nearby destinations use detailed relief. International routes use a lower-resolution world map. Use a city or enter a named point from 85°S to 85°N. Some devices use a flat map. Place matches come from a built-in travel list and a compressed, rounded subset of <a href="https://www.geonames.org/export/" rel="noopener" target="_blank">GeoNames</a> via cities.json 1.1.67, <a href="https://creativecommons.org/licenses/by/4.0/" rel="noopener" target="_blank">CC BY 4.0</a>. Live place search uses <a href="https://open-meteo.com/en/docs/geocoding-api" rel="noopener" target="_blank">Open-Meteo</a> (GeoNames data) and <a href="https://en.wikipedia.org/" rel="noopener" target="_blank">Wikipedia</a> (CC BY-SA 4.0). The text you search goes to those two services.</p><p><a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener noreferrer">Mapzen Terrain Tiles on AWS</a> · accessed 24 December 2026. Global ETOPO1 terrain data U.S. National Oceanic and Atmospheric Administration. Global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey.</p><p><a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Regional terrain sources and attribution</a> are included in <a href="/2026recap/credits.html" target="_blank" rel="noopener">the credits file</a>.</p><small>Fonts from Google Fonts via Fontsource. Icons by Lucide. MP4 muxer by Vanilagy. License texts are embedded in the credits file.</small>',
    )
  function captionText() {
    const last = P.legs.at(-1).stops.at(-1).n
    const best = P.legs.slice().sort((a, b) => b.dist - a.dist)[0]
    return (
      (state.hook.trim() || 'My ' + state.year + ' in trips.') +
      '\n\n' +
      P.legs.length +
      ' ' +
      (P.legs.length === 1 ? 'trip' : 'trips') +
      '. ' +
      P.count +
      ' places. About ' +
      fmt(P.total) +
      ' km.\n\nLongest trip on my map? ' +
      best.stops.map((p) => p.n).join(' → ') +
      '.\nLast pin on the map → ' +
      last +
      '.\n\nWhich place would you go back to tomorrow?'
    )
  }
  function kit() {
    modal(
      'Creator kit',
      '<p>Post the question to Stories first. Share the reel next to reveal the answer.</p><button class="primary wide" id="quiz">' +
        svg('sparkles') +
        'Save “Guess my km” Story</button><small>Answer ' +
        challenge(P).correct +
        ' · ' +
        fmt(P.total) +
        ' km. Keep this part a surprise.</small><button class="secondary wide" id="png">' +
        svg('image') +
        'Save 9:16 cover</button><label>Reel caption<textarea id="caption" rows="5">' +
        esc(captionText()) +
        '</textarea></label><button class="secondary wide" id="copy">' +
        svg('copy') +
        'Copy caption</button><h3>Finish the edit</h3><ol><li><b>0–' +
        P.intro.toFixed(2) +
        's</b> · Use the photo opener or replace this shot with a clip of yourself. Keep your question on screen.</li><li><b>' +
        P.intro.toFixed(2) +
        's</b> · Align the first route with a downbeat from a track you can use.</li><li><b>' +
        P.finish.toFixed(2) +
        's</b> · Let the total land. Hold the map through ' +
        P.duration.toFixed(2) +
        's. Use the saved PNG as the cover.</li></ol><details><summary>All cut points</summary><p>' +
        P.legs.map((l) => l.start.toFixed(2) + 's · ' + esc(l.name)).join('<br>') +
        '</p></details>',
    )
    $('png').onclick = getCover
    $('quiz').onclick = () => getCover(true)
    $('copy').onclick = async () => {
      try {
        await navigator.clipboard.writeText($('caption').value)
        $('copy').textContent = 'Copied'
      } catch {
        $('caption').select()
        $('copy').textContent = document.execCommand('copy') ? 'Copied' : 'Select and copy the caption'
      }
    }
  }
  $('kit').onclick = kit
  dlg.addEventListener('click', (e) => {
    if (e.target.closest('#start')) edit(-1, demo)
  })
  const delay = () => new Promise((r) => setTimeout(r, 0))
  const fps = 30
  let cancelled = false
  async function config() {
    if (!window.VideoEncoder || !window.VideoFrame) return null
    for (const codec of ['avc1.420028', 'avc1.4d0028', 'avc1.640028']) {
      const cfg = {
        codec,
        width: W,
        height: H,
        bitrate: 10000000,
        framerate: fps,
        latencyMode: 'quality',
        avc: { format: 'avc' },
      }
      try {
        if ((await VideoEncoder.isConfigSupported(cfg)).supported) return cfg
      } catch {}
    }
    return null
  }
  const monitor = (f) => {
    $('progress').value = f
    $('percent').textContent = Math.round(f * 100) + '% complete'
  }
  async function encode(c, cfg) {
    const target = new Mp4Muxer.ArrayBufferTarget(),
      mux = new Mp4Muxer.Muxer({
        target,
        video: { codec: 'avc', width: W, height: H, frameRate: fps },
        fastStart: 'in-memory',
        firstTimestampBehavior: 'offset',
      })
    const ctx = c.getContext('2d', { alpha: false })
    let failure
    const encoder = new VideoEncoder({
      output: (chunk, info) => {
        try {
          mux.addVideoChunk(chunk, info)
        } catch (e) {
          failure = e
        }
      },
      error: (e) => (failure = e),
    })
    try {
      encoder.configure(cfg)
      const count = Math.ceil(P.duration * fps)
      for (let i = 0; i < count; i++) {
        if (failure) throw failure
        if (cancelled) return
        paint(ctx, P, i / fps, state)
        const t = Math.round((i * 1e6) / fps)
        const frame = new VideoFrame(c, { timestamp: t, duration: Math.round(((i + 1) * 1e6) / fps) - t })
        try {
          encoder.encode(frame, { keyFrame: i % 60 === 0 })
        } finally {
          frame.close()
        }
        if (i % 4 === 0) {
          monitor(i / count)
          await delay()
        }
        while (encoder.encodeQueueSize > 5 && !failure && !cancelled)
          await new Promise((r) => setTimeout(r, 5))
      }
      await encoder.flush()
      if (failure) throw failure
      mux.finalize()
      return new Blob([target.buffer], { type: 'video/mp4' })
    } finally {
      if (encoder.state !== 'closed') encoder.close()
    }
  }
  function recordType() {
    return (
      window.MediaRecorder &&
      HTMLCanvasElement.prototype.captureStream &&
      ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((type) =>
        MediaRecorder.isTypeSupported(type),
      )
    )
  }
  async function record(c, mimeType) {
    const ctx = c.getContext('2d', { alpha: false })
    paint(ctx, P, 0, state)
    const stream = c.captureStream(fps),
      chunks = []
    try {
      const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 11000000 })
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data)
      }
      await new Promise((resolve, reject) => {
        let id
        const hidden = () => {
          if (document.hidden)
            stop(Error('Recording paused when the tab was hidden. Keep this tab open and try again.'))
        }
        const clean = () => {
          cancelAnimationFrame(id)
          document.removeEventListener('visibilitychange', hidden)
        }
        function stop(err) {
          clean()
          if (rec.state !== 'inactive') rec.stop()
          if (err) reject(err)
        }
        rec.onerror = (e) => {
          clean()
          reject(e.error || Error('Video recording failed.'))
        }
        rec.onstop = () => {
          clean()
          resolve()
        }
        rec.start()
        document.addEventListener('visibilitychange', hidden)
        const start = performance.now()
        function tick() {
          if (cancelled) return stop()
          try {
            const t = Math.min(P.duration, (performance.now() - start) / 1000)
            paint(ctx, P, t, state)
            monitor(t / P.duration)
            if (t === P.duration) stop()
            else id = requestAnimationFrame(tick)
          } catch (e) {
            stop(e)
          }
        }
        tick()
      })
      return new Blob(chunks, { type: mimeType.split(';')[0] })
    } finally {
      stream.getTracks().forEach((t) => t.stop())
    }
  }
  async function exportReel() {
    if (busy || !ready) return
    busy = true
    cancelled = false
    modal(
      'Making your reel',
      '<p id="encoding">Checking video support…</p><progress value="0" max="1" id="progress"></progress><p id="percent">0% complete</p><button id="cancel" class="secondary wide">Cancel</button>',
      false,
    )
    $('cancel').onclick = () => {
      cancelled = true
      $('cancel').disabled = true
      $('cancel').textContent = 'Stopping…'
    }
    try {
      const c = fullCanvas(),
        cfg = await config(),
        type = recordType()
      let file
      if (cfg) {
        $('encoding').textContent = 'Rendering the map frame by frame. Keep this tab open.'
        try {
          file = await encode(c, cfg)
        } catch (e) {
          if (!type) throw e
          console.warn('Using real-time video export.', e)
        }
      }
      if (!file && !cancelled) {
        if (!type)
          throw Error(
            'Video encoding is unavailable here. Open this page in a recent desktop Chrome or Edge and try again.',
          )
        $('encoding').textContent = 'Recording in real time. Keep this tab visible until the video is ready.'
        file = await record(c, type)
      }
      if (cancelled) {
        dlg.close()
        return
      }
      if (!file?.size) throw Error('The recording was empty. Try a current desktop browser.')
      if (previousURL) URL.revokeObjectURL(previousURL)
      previousURL = URL.createObjectURL(file)
      const ext = file.type.includes('mp4') ? 'mp4' : 'webm'
      modal(
        'Your reel is ready',
        '<p>' +
          fmt(P.total) +
          ' km · ' +
          P.count +
          ' places · ' +
          P.duration.toFixed(1) +
          ' seconds</p><p>1080 × 1920 · ' +
          ext.toUpperCase() +
          ' · ' +
          (file.size / 1e6).toFixed(1) +
          ' MB · Silent</p><a class="primary wide" id="save" download="Triproll-' +
          state.year +
          '.' +
          ext +
          '" href="' +
          previousURL +
          '">Save video (.' +
          ext +
          ')</a><button class="secondary wide" id="coverNow">' +
          svg('image') +
          'Save matching cover</button><button class="secondary wide" id="captionNow">' +
          svg('ticket') +
          'Get quiz, caption &amp; edit points</button><small>Save your video first. Add audio in the app where you post.</small><p style="margin-top:18px"><a href="https://www.yatraflow.in/" target="_blank" rel="noopener noreferrer">Plan your next trip with YatraFlow ↗</a></p>',
      )
      $('coverNow').onclick = getCover
      $('captionNow').onclick = () => {
        const back = $('save')
        kit()
        $('box').append(back)
      }
    } catch (e) {
      if (cancelled) dlg.close()
      else {
        modal(
          'Couldn’t export video',
          '<p role="alert">' +
            esc(e.message || 'Try opening this file in a current browser.') +
            '</p><button id="rescue" class="secondary wide">Save cover instead</button>',
        )
        $('rescue').onclick = getCover
      }
    } finally {
      busy = false
    }
  }
  $('export').onclick = exportReel
  async function boot() {
    $('export').disabled = true
    rows()
    select(0)
    try {
      await Promise.all([
        indexCities(),
        worldImage.decode(),
        atlas.decode(),
        ...['800 40px Jakarta', '400 80px Poster', '700 80px Pen', '700 20px Sora'].map((s) =>
          document.fonts.load(s),
        ),
      ])
      try {
        const r = await fetch('/2026recap/alt.bin')
        if (!r.ok) throw Error('No elevation data')
        heights.set(new Uint8Array(await r.arrayBuffer()))
        initTerrain()
      } catch (e) {
        console.warn('Flat relief fallback', e)
      }
      ready = true
      render()
      if (tab === 2) styleChoices()
      show('boot', false)
      $('export').disabled = false
    } catch (e) {
      $('boot').textContent = 'The offline map could not open. Try a current version of Chrome or Edge.'
      console.error(e)
    }
  }
  boot()
})()
