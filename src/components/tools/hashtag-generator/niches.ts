/**
 * The hand-picked niche sets behind `/tools/hashtag-generator`.
 *
 * Editorial, not data. Each set is tags people in that niche commonly write,
 * chosen by hand per language, and the page says exactly that: they are not
 * ranked by volume, and nothing on the page claims they are popular or that
 * they raise reach. A Spanish reader gets Spanish tags, because a hashtag is
 * a word in a language, not a string to translate.
 *
 * `keywords` are what a topic is matched on, in both languages, lowercase and
 * accent-free (the matcher folds the topic the same way).
 */

export interface Niche {
  id: string;
  keywords: string[];
  tags: { en: string[]; es: string[] };
}

export const NICHES: Niche[] = [
  {
    id: 'coffee',
    keywords: ['coffee', 'cafe', 'espresso', 'latte', 'barista', 'roastery', 'cafeteria'],
    tags: {
      en: ['coffee', 'coffeeshop', 'specialtycoffee', 'coffeelover', 'barista', 'latteart', 'coffeetime', 'localcoffee'],
      es: ['cafe', 'cafeteria', 'cafedeespecialidad', 'amantesdelcafe', 'barista', 'arteenlatte', 'horadelcafe', 'cafelocal'],
    },
  },
  {
    id: 'food',
    keywords: ['food', 'restaurant', 'recipe', 'cooking', 'chef', 'bakery', 'comida', 'restaurante', 'receta', 'cocina', 'panaderia'],
    tags: {
      en: ['food', 'foodie', 'restaurant', 'homecooking', 'recipe', 'foodphotography', 'eatlocal', 'chef'],
      es: ['comida', 'gastronomia', 'restaurante', 'cocinacasera', 'receta', 'fotografiagastronomica', 'comerlocal', 'chef'],
    },
  },
  {
    id: 'fitness',
    keywords: ['fitness', 'gym', 'workout', 'training', 'yoga', 'pilates', 'running', 'gimnasio', 'entrenamiento', 'entrenador'],
    tags: {
      en: ['fitness', 'workout', 'gym', 'personaltrainer', 'strengthtraining', 'fitnessmotivation', 'homeworkout', 'running'],
      es: ['fitness', 'entrenamiento', 'gimnasio', 'entrenadorpersonal', 'fuerza', 'motivacionfitness', 'entrenarencasa', 'running'],
    },
  },
  {
    id: 'travel',
    keywords: ['travel', 'trip', 'hotel', 'tourism', 'vacation', 'viaje', 'viajes', 'turismo', 'vacaciones'],
    tags: {
      en: ['travel', 'travelgram', 'wanderlust', 'traveltips', 'boutiquehotel', 'roadtrip', 'travelphotography', 'explore'],
      es: ['viajes', 'viajar', 'turismo', 'consejosdeviaje', 'hotelboutique', 'escapada', 'fotografiadeviajes', 'explorar'],
    },
  },
  {
    id: 'fashion',
    keywords: ['fashion', 'clothing', 'style', 'outfit', 'boutique', 'moda', 'ropa', 'estilo'],
    tags: {
      en: ['fashion', 'style', 'ootd', 'outfitinspo', 'sustainablefashion', 'boutique', 'streetstyle', 'shopsmall'],
      es: ['moda', 'estilo', 'look', 'lookdeldia', 'modasostenible', 'boutique', 'estilocallejero', 'compralocal'],
    },
  },
  {
    id: 'beauty',
    keywords: ['beauty', 'skincare', 'makeup', 'salon', 'nails', 'hair', 'belleza', 'maquillaje', 'peluqueria', 'cosmetica'],
    tags: {
      en: ['beauty', 'skincare', 'makeup', 'skincareroutine', 'cleanbeauty', 'hairsalon', 'nailart', 'selfcare'],
      es: ['belleza', 'cuidadodelapiel', 'maquillaje', 'rutinafacial', 'cosmeticanatural', 'peluqueria', 'unas', 'autocuidado'],
    },
  },
  {
    id: 'realEstate',
    keywords: ['real estate', 'realestate', 'realtor', 'property', 'home', 'house', 'inmobiliaria', 'piso', 'vivienda', 'casa'],
    tags: {
      en: ['realestate', 'realtor', 'justlisted', 'homeforsale', 'dreamhome', 'househunting', 'propertyinvestment', 'newhome'],
      es: ['inmobiliaria', 'agenteinmobiliario', 'pisoenventa', 'casaenventa', 'casadetussuenos', 'buscandocasa', 'inversioninmobiliaria', 'nuevohogar'],
    },
  },
  {
    id: 'photography',
    keywords: ['photo', 'photography', 'photographer', 'camera', 'fotografia', 'fotografo', 'foto'],
    tags: {
      en: ['photography', 'photographer', 'portraitphotography', 'photooftheday', 'streetphotography', 'weddingphotographer', 'naturephotography', 'behindthescenes'],
      es: ['fotografia', 'fotografo', 'retrato', 'fotodeldia', 'fotografiacallejera', 'fotografodebodas', 'fotografiadenaturaleza', 'detrasdecamaras'],
    },
  },
  {
    id: 'smallBusiness',
    keywords: ['small business', 'smallbusiness', 'shop', 'store', 'local', 'negocio', 'tienda', 'pyme', 'emprendedor', 'emprendimiento'],
    tags: {
      en: ['smallbusiness', 'shopsmall', 'supportlocal', 'smallbusinessowner', 'entrepreneur', 'shoplocal', 'handmade', 'behindthebusiness'],
      es: ['pequenonegocio', 'compralocal', 'apoyalolocal', 'emprendedor', 'emprendimiento', 'comerciolocal', 'hechoamano', 'pyme'],
    },
  },
  {
    id: 'ecommerce',
    keywords: ['ecommerce', 'online store', 'shopify', 'dtc', 'product', 'tienda online', 'producto'],
    tags: {
      en: ['ecommerce', 'onlineshop', 'shopify', 'newarrivals', 'productlaunch', 'shopnow', 'dtc', 'giftideas'],
      es: ['ecommerce', 'tiendaonline', 'shopify', 'novedades', 'lanzamiento', 'compraonline', 'marcapropia', 'ideasderegalo'],
    },
  },
  {
    id: 'startup',
    keywords: ['startup', 'saas', 'software', 'app', 'founder', 'tech', 'ai', 'indie', 'fundador', 'tecnologia'],
    tags: {
      en: ['startup', 'saas', 'buildinpublic', 'founder', 'indiehackers', 'productlaunch', 'tech', 'ai'],
      es: ['startup', 'saas', 'construirenpublico', 'fundador', 'emprendimientodigital', 'lanzamiento', 'tecnologia', 'ia'],
    },
  },
  {
    id: 'marketing',
    keywords: ['marketing', 'social media', 'content', 'seo', 'branding', 'agency', 'contenido', 'agencia', 'redes sociales'],
    tags: {
      en: ['marketing', 'digitalmarketing', 'socialmediamarketing', 'contentmarketing', 'branding', 'marketingtips', 'seo', 'contentcreator'],
      es: ['marketing', 'marketingdigital', 'redessociales', 'marketingdecontenidos', 'branding', 'consejosdemarketing', 'seo', 'creadordecontenido'],
    },
  },
  {
    id: 'wellness',
    keywords: ['wellness', 'health', 'mental health', 'meditation', 'nutrition', 'therapy', 'bienestar', 'salud', 'meditacion', 'nutricion'],
    tags: {
      en: ['wellness', 'mentalhealth', 'selfcare', 'mindfulness', 'nutrition', 'healthyliving', 'meditation', 'wellbeing'],
      es: ['bienestar', 'saludmental', 'autocuidado', 'mindfulness', 'nutricion', 'vidasana', 'meditacion', 'salud'],
    },
  },
  {
    id: 'pets',
    keywords: ['pet', 'pets', 'dog', 'cat', 'puppy', 'vet', 'mascota', 'mascotas', 'perro', 'gato', 'veterinario'],
    tags: {
      en: ['dogsofinstagram', 'catsofinstagram', 'petlovers', 'puppy', 'adoptdontshop', 'dogtraining', 'petcare', 'rescuedog'],
      es: ['perrosdeinstagram', 'gatosdeinstagram', 'amantesdelosanimales', 'cachorro', 'adoptanocompres', 'adiestramientocanino', 'cuidadodemascotas', 'perrorescatado'],
    },
  },
  {
    id: 'handmade',
    keywords: ['handmade', 'craft', 'art', 'artist', 'ceramics', 'jewelry', 'illustration', 'artesania', 'arte', 'artista', 'ceramica', 'joyeria', 'ilustracion'],
    tags: {
      en: ['handmade', 'artist', 'artwork', 'illustration', 'ceramics', 'handmadejewelry', 'makersgonnamake', 'artistsoninstagram'],
      es: ['hechoamano', 'artista', 'arte', 'ilustracion', 'ceramica', 'joyeriaartesanal', 'artesania', 'artistasdeinstagram'],
    },
  },
  {
    id: 'education',
    keywords: ['education', 'course', 'teacher', 'coaching', 'coach', 'learning', 'tutor', 'educacion', 'curso', 'profesor', 'formacion'],
    tags: {
      en: ['education', 'onlinecourse', 'learning', 'teachersofinstagram', 'coaching', 'studytips', 'elearning', 'lifelonglearning'],
      es: ['educacion', 'cursoonline', 'aprendizaje', 'profesores', 'coaching', 'consejosdeestudio', 'formaciononline', 'aprenderjuntos'],
    },
  },
];
