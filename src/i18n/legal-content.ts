/**
 * Localized legal copy for /privacy and /terms.
 *
 * The bodies live here rather than in the JSON catalogues because they contain
 * inline links and tables, which are awkward to keep correct as flat message
 * strings. Both locales share one block structure, so a policy change cannot
 * silently land in only one language. `LegalDocument` renders the blocks and
 * turns `[label](href)` into a link.
 *
 * Every statement here must match what the code actually does. Where only the
 * owner can supply a fact (legal entity, postal address, jurisdiction, DMCA
 * agent registration), the text deliberately avoids inventing it and a
 * `TODO(owner)` comment marks the exact spot.
 */

import { TERMS_VERSION } from "@/lib/legal-version";

export type LegalLocale = "en" | "es";

export type LegalBlock =
  | { kind: "p"; text: string }
  | { kind: "h2"; id?: string; text: string }
  | { kind: "h3"; text: string }
  | { kind: "ul"; items: string[] }
  | { kind: "table"; head: [string, string]; rows: [string, string][] };

export interface LegalDoc {
  title: string;
  lastUpdated: string;
  intro: string;
  blocks: LegalBlock[];
}

const EMAIL = "rocoursebusiness@gmail.com";
const EMAIL_LINK = `[${EMAIL}](mailto:${EMAIL})`;
const DMCA_LINK = `[${EMAIL}](mailto:${EMAIL}?subject=DMCA%20notice)`;

function buildPrivacy(locale: LegalLocale): LegalDoc {
  const s = (en: string, es: string) => (locale === "es" ? es : en);

  return {
    title: s("Privacy Policy", "Política de privacidad"),
    lastUpdated: s("December 30, 2026", "30 de diciembre de 2026"),
    intro: s(
      "RoCourse is a free course for learning Luau and Roblox game development. This policy explains what data the site collects, why we collect it, how long we keep it, and the choices you have.",
      "RoCourse es un curso gratuito para aprender Luau y desarrollo de juegos en Roblox. Esta política explica qué datos recoge el sitio, por qué los recogemos, cuánto tiempo los conservamos y qué opciones tienes."
    ),
    blocks: [
      // Dated notice for the public-profile default change. The policy promises
      // notice before a material change; this records the change and the opt-out
      // in both languages without touching the rest of the text.
      {
        kind: "h2",
        id: "change-notice",
        text: s(
          "Change notice — December 9, 2026",
          "Aviso de cambio — 9 de diciembre de 2026"
        ),
      },
      {
        kind: "p",
        text: s(
          "On December 9, 2026, profile pages became public by default. Anyone with the link can open a profile page. Any learner can make their profile private in Settings at any time; a private profile and its certificates are then hidden from everyone but the learner.",
          "El 9 de diciembre de 2026, las páginas de perfil pasaron a ser públicas por defecto. Cualquiera con el enlace puede abrir una página de perfil. Cualquier persona puede hacer su perfil privado en Ajustes cuando quiera; el perfil privado y sus certificados quedan entonces ocultos para todos menos para ella."
        ),
      },

      { kind: "h2", text: s("The short version", "La versión corta") },
      {
        kind: "ul",
        items: [
          s(
            "The course works without an account. Guest progress stays in your browser. Signed-in accounts appear on the weekly leaderboard by default with their display name and weekly XP, and can hide themselves in Settings. If you choose a name for the weekly leaderboard as a guest, we store an anonymous device ID, that name, and your weekly XP.",
            "El curso funciona sin cuenta. El progreso de invitado se queda en tu navegador. Las cuentas con sesión aparecen en la clasificación semanal por defecto con su nombre visible y su XP semanal, y pueden ocultarse en Ajustes. Si eliges un nombre para la clasificación semanal como invitado, guardamos un identificador anónimo del dispositivo, ese nombre y tu XP semanal."
          ),
          s(
            "Accounts are optional and store a display name, an email address, and a hashed password.",
            "Las cuentas son opcionales y guardan un nombre visible, una dirección de correo y una contraseña cifrada con hash."
          ),
          s(
            "Signed-in progress is synced to our servers so you can continue on another device. You can export or reset it at any time.",
            "El progreso con sesión iniciada se sincroniza con nuestros servidores para que continúes en otro dispositivo. Puedes exportarlo o restablecerlo cuando quieras."
          ),
          s(
            "Every account has a profile page with its display name, handle and certificates. It is public by default and reachable by anyone with the link, it is not indexed by search engines, and you can make it private in Settings at any time. Your email is never shown.",
            "Cada cuenta tiene una página de perfil con su nombre visible, su nombre de usuario y sus certificados. Es pública por defecto y cualquiera con el enlace puede abrirla, no la indexan los buscadores, y puedes hacerla privada en Ajustes cuando quieras. Tu correo nunca se muestra."
          ),
          s(
            "We use privacy-friendly, aggregate analytics. We do not use advertising cookies, track you across other sites, or sell your personal data.",
            "Usamos analítica agregada y respetuosa con la privacidad. No usamos cookies publicitarias, no te seguimos por otros sitios y no vendemos tus datos personales."
          ),
          s(
            "You can delete your account and its server-side data yourself, in Settings.",
            "Puedes eliminar tu cuenta y sus datos del servidor tú mismo, en Ajustes."
          ),
        ],
      },

      { kind: "h2", text: s("Who is responsible", "Quién es responsable") },
      {
        kind: "p",
        text: s(
          `The data controller is RoCourse, operated by an individual in the United States. You can reach the controller at ${EMAIL_LINK}.`,
          `El responsable del tratamiento es RoCourse, operado por una persona individual en Estados Unidos. Puedes contactar con el responsable en ${EMAIL_LINK}.`
        ),
      },
      {
        kind: "p",
        text: s(
          "This policy covers the RoCourse website and every feature it offers, including the course, playground, weekly leaderboard, community questions, showcase and feedback.",
          "Esta política cubre el sitio de RoCourse y todas sus funciones, incluidos el curso, el playground, la clasificación semanal, las preguntas de la comunidad, la vitrina y los comentarios."
        ),
      },

      {
        kind: "h2",
        text: s("What we collect and why", "Qué recogemos y por qué"),
      },
      {
        kind: "p",
        text: s(
          "For each purpose we list what we use and the lawful basis under the GDPR. Where a basis is legitimate interests, you can object (see your rights below).",
          "Para cada finalidad indicamos qué usamos y la base jurídica conforme al RGPD. Cuando la base es el interés legítimo, puedes oponerte (consulta tus derechos más abajo)."
        ),
      },
      {
        kind: "h3",
        text: s("Account data", "Datos de la cuenta"),
      },
      {
        kind: "p",
        text: s(
          "To create your account and let you sign in we store your display name, your email address, and a bcrypt hash of your password. The basis is performance of the contract you accept when you create the account (GDPR Art. 6(1)(b)).",
          "Para crear tu cuenta y permitirte iniciar sesión guardamos tu nombre visible, tu dirección de correo y un hash bcrypt de tu contraseña. La base es la ejecución del contrato que aceptas al crear la cuenta (art. 6.1.b del RGPD)."
        ),
      },
      {
        kind: "h3",
        text: s("Progress and backups", "Progreso y copias de seguridad"),
      },
      {
        kind: "p",
        text: s(
          "Lesson progress, streaks, quiz results, daily challenges, bookmarks, drill scores and recently viewed lessons are saved in your browser. When you are signed in, a copy is synced to our database so it can be restored on another device. Private lesson notes are saved with your progress and synced to our database when you are signed in. The basis is performance of the contract (Art. 6(1)(b)).",
          "El progreso de las lecciones, las rachas, los resultados de los cuestionarios, los retos diarios, los marcadores, las puntuaciones de los ejercicios y las lecciones vistas recientemente se guardan en tu navegador. Cuando tienes la sesión iniciada, una copia se sincroniza con nuestra base de datos para poder restaurarla en otro dispositivo. Las notas privadas de las lecciones se guardan con tu progreso y se sincronizan con nuestra base de datos cuando tienes la sesión iniciada. La base es la ejecución del contrato (art. 6.1.b)."
        ),
      },
      {
        kind: "p",
        text: s(
          "A private note is text you write for a lesson step. When you are signed in, it is saved to your account with your progress. Only you can see your notes; they are never shown on your profile, the leaderboard or certificates. You can delete a note at any time with the Clear note button.",
          "Una nota privada es el texto que escribes para un paso de una lección. Cuando tienes la sesión iniciada, se guarda en tu cuenta junto con tu progreso. Solo tú puedes ver tus notas; nunca se muestran en tu perfil, la clasificación ni tus certificados. Puedes borrar una nota cuando quieras con el botón Borrar nota."
        ),
      },
      {
        kind: "h3",
        text: s(
          "Public content and the leaderboard",
          "Contenido público y la clasificación"
        ),
      },
      {
        kind: "p",
        text: s(
          "An account's profile page — display name, handle, avatar, chosen title and status, progress statistics and certificates — and a signed-in learner's weekly leaderboard entry (display name, handle where the profile is public, and weekly XP) are processed because running the course's community features is a legitimate interest (Art. 6(1)(f)); both are visible by default and you can turn either off in Settings. A question, an answer or a showcase submission is processed because you chose to publish it (consent, Art. 6(1)(a)). You can withdraw that consent at any time by asking us to remove content you posted; you can object to the profile or leaderboard processing at any time by making the profile private, hiding yourself, or emailing us.",
          "La página de perfil de una cuenta —nombre visible, nombre de usuario, avatar, título y estado elegidos, estadísticas de progreso y certificados— y la entrada semanal de una cuenta en la clasificación (nombre visible, nombre de usuario cuando el perfil es público y XP semanal) se tratan porque mantener las funciones comunitarias del curso es un interés legítimo (art. 6.1.f); ambas son visibles por defecto y puedes desactivar cualquiera de las dos en Ajustes. Una pregunta, una respuesta o un envío de la vitrina se tratan porque decidiste publicarlos (consentimiento, art. 6.1.a). Puedes retirar ese consentimiento cuando quieras pidiéndonos que eliminemos el contenido que publicaste; puedes oponerte al tratamiento del perfil o de la clasificación cuando quieras haciendo privado el perfil, ocultándote o escribiéndonos."
        ),
      },
      {
        kind: "h3",
        text: s("Security and abuse prevention", "Seguridad y prevención de abusos"),
      },
      {
        kind: "p",
        text: s(
          "We process the request's IP address and short-lived rate-limit counters to keep the service available and to stop spam, brute-force sign-ins and abuse (legitimate interests, Art. 6(1)(f)). See the dedicated section below.",
          "Tratamos la dirección IP de la solicitud y contadores efímeros de límite de velocidad para mantener el servicio disponible y frenar el spam, los intentos de inicio de sesión por fuerza bruta y los abusos (interés legítimo, art. 6.1.f). Consulta la sección específica más abajo."
        ),
      },
      {
        kind: "h3",
        text: s("Analytics", "Analítica"),
      },
      {
        kind: "p",
        text: s(
          "We collect aggregate page views, referrer and device type to understand how the course is used and improve it (legitimate interests, Art. 6(1)(f)). Analytics never includes your email, your account ID or your lesson content.",
          "Recogemos vistas de página agregadas, la procedencia y el tipo de dispositivo para entender cómo se usa el curso y mejorarlo (interés legítimo, art. 6.1.f). La analítica nunca incluye tu correo, el identificador de tu cuenta ni el contenido de tus lecciones."
        ),
      },
      {
        kind: "h3",
        text: s("Legal obligations", "Obligaciones legales"),
      },
      {
        kind: "p",
        text: s(
          "We may process and preserve data when we receive a valid legal request or a copyright notice that requires action (legal obligation, Art. 6(1)(c), or legitimate interests, Art. 6(1)(f)).",
          "Podemos tratar y conservar datos cuando recibimos una solicitud legal válida o una notificación de derechos de autor que exige actuar (obligación legal, art. 6.1.c, o interés legítimo, art. 6.1.f)."
        ),
      },

      { kind: "h2", text: s("Account data", "Datos de la cuenta") },
      {
        kind: "p",
        text: s(
          "Creating an account stores your display name, email address and password hash. The plaintext password is never stored or logged. Your email is masked even in your own account menu, and it is never shown on a profile page or the leaderboard.",
          "Crear una cuenta guarda tu nombre visible, tu correo y el hash de tu contraseña. La contraseña en claro nunca se guarda ni se registra. Tu correo aparece enmascarado incluso en tu propio menú de cuenta, y nunca se muestra en un perfil público ni en la clasificación."
        ),
      },
      {
        kind: "p",
        text: s(
          "Signing in sets a single session cookie from our authentication layer (Auth.js). It lasts up to 30 days, is required to stay signed in, and is removed when you sign out.",
          "Iniciar sesión crea una única cookie de sesión desde nuestra capa de autenticación (Auth.js). Dura hasta 30 días, es necesaria para mantener la sesión y se elimina al cerrar sesión."
        ),
      },

      {
        kind: "h2",
        text: s("Guest mode and the weekly leaderboard", "Modo invitado y clasificación semanal"),
      },
      {
        kind: "p",
        text: s(
          "You can use the entire course as a guest, without an account and without giving us an email address. Guest progress stays in your browser.",
          "Puedes usar todo el curso como invitado, sin cuenta y sin darnos una dirección de correo. El progreso de invitado se queda en tu navegador."
        ),
      },
      {
        kind: "p",
        text: s(
          "The weekly leaderboard is public. A signed-in account appears there by default with its display name, its handle if the profile is public, and its weekly XP; you can hide yourself at any time in Settings. If you choose a display name as a guest, your browser sends a random device ID, that name, and your weekly XP to our server, and we store them so the board can show your progress. The ID is stored with the name you chose and your weekly XP, and is not linked to your email or any account.",
          "La clasificación semanal es pública. Una cuenta con sesión aparece allí por defecto con su nombre visible, su nombre de usuario si el perfil es público y su XP semanal; puedes ocultarte cuando quieras en Ajustes. Si eliges un nombre visible como invitado, tu navegador envía a nuestro servidor un identificador aleatorio del dispositivo, ese nombre y tu XP semanal, y los guardamos para que la tabla muestre tu progreso. El identificador se guarda junto con el nombre que elegiste y tu XP semanal, y no está vinculado a tu correo ni a ninguna cuenta."
        ),
      },
      {
        kind: "p",
        text: s(
          "To have a leaderboard row removed, hide yourself in Settings or email us; deleting your account also removes its rows. Guest leaderboard rows are not tied to an account and are not deleted automatically. You can stop appearing by not setting a name on a new device, and you can email us to ask for a guest row to be removed; because the ID is anonymous, we may ask you to confirm the ID stored in your browser.",
          "Para que se elimine una fila de la clasificación, ocúltate en Ajustes o escríbenos; eliminar tu cuenta también borra sus filas. Las filas de invitado no están vinculadas a una cuenta y no se eliminan automáticamente. Puedes dejar de aparecer no poniendo un nombre en un dispositivo nuevo, y puedes escribirnos para pedir que se elimine una fila de invitado; como el identificador es anónimo, puede que te pidamos que confirmes el identificador guardado en tu navegador."
        ),
      },

      {
        kind: "h2",
        text: s("IP addresses and rate limiting", "Direcciones IP y límites de velocidad"),
      },
      {
        kind: "p",
        text: s(
          "Like every website, our servers receive your IP address with each request. We use it for one purpose: limiting abuse across sign-ups, sign-ins, guest leaderboard posts, resource uploads, polls and feedback. The counters live in our database as short-lived rows keyed by a one-way hash of the address. We do not store the raw address in our database.",
          "Como cualquier sitio web, nuestros servidores reciben tu dirección IP con cada solicitud. La usamos para una sola finalidad: limitar abusos en registros, inicios de sesión, publicaciones de invitados en la clasificación, subidas de recursos, encuestas y comentarios. Los contadores viven en nuestra base de datos como filas efímeras identificadas por un hash unidireccional de la dirección. No guardamos la dirección sin tratar en nuestra base de datos."
        ),
      },
      {
        kind: "p",
        text: s(
          "Sign-in and sign-up counters are deleted after 15 minutes. Other rate-limit counters are deleted after 24 hours. Our hosting providers keep their own short-lived access logs, which include IP addresses, under their retention policies.",
          "Los contadores de inicio de sesión y registro se eliminan a los 15 minutos. Los demás contadores de límite de velocidad se eliminan a las 24 horas. Nuestros proveedores de alojamiento mantienen sus propios registros de acceso efímeros, que incluyen direcciones IP, según sus políticas de conservación."
        ),
      },
      {
        kind: "p",
        text: s(
          "We do not use IP addresses to profile you, target advertising, or track you across sites. The notice and consent requirements that apply to cookies do not apply to this strictly necessary security processing, but we disclose it here anyway.",
          "No usamos direcciones IP para elaborar perfiles, dirigir publicidad ni rastrearte entre sitios. Los requisitos de información y consentimiento aplicables a las cookies no se aplican a este tratamiento de seguridad estrictamente necesario, pero lo explicamos aquí de todos modos."
        ),
      },

      { kind: "h2", text: s("Cookies and analytics", "Cookies y analítica") },
      {
        kind: "p",
        text: s(
          "The only cookie we set is the session cookie described above. We do not use advertising or cross-site tracking cookies.",
          "La única cookie que instalamos es la cookie de sesión descrita arriba. No usamos cookies publicitarias ni de seguimiento entre sitios."
        ),
      },
      {
        kind: "p",
        text: s(
          "We use Cloudflare Web Analytics on the Cloudflare deployment and Vercel Analytics otherwise. Both report aggregate page views, referrer and device type. Cloudflare describes its product as cookieless: no cookies, no local storage, no fingerprinting and no cross-site tracking. Neither product receives your account data, email or lesson content.",
          "Usamos Cloudflare Web Analytics en el despliegue de Cloudflare y Vercel Analytics en los demás casos. Ambos informan de vistas de página agregadas, procedencia y tipo de dispositivo. Cloudflare describe su producto como sin cookies: sin cookies, sin almacenamiento local, sin huellas digitales y sin seguimiento entre sitios. Ninguno de los dos recibe los datos de tu cuenta, tu correo ni el contenido de tus lecciones."
        ),
      },

      { kind: "h2", text: s("Public profiles", "Perfiles públicos") },
      {
        kind: "p",
        text: s(
          "Every account has a profile page at /u/<handle>. It is public by default: anyone with the link can open it and see your display name, handle, avatar, chosen title and status, XP level, lesson and streak statistics, quiz and drill counts, completed courses and certificates, follower and following counts, and a recent-activity calendar. It never shows your email.",
          "Cada cuenta tiene una página de perfil en /u/<handle>. Es pública por defecto: cualquiera con el enlace puede abrirla y ver tu nombre visible, tu nombre de usuario, tu avatar, el título y el estado que elegiste, tu nivel de XP, tus estadísticas de lecciones y rachas, tus recuentos de cuestionarios y ejercicios, tus cursos completados y tus certificados, tu número de seguidores y seguidos, y un calendario de actividad reciente. Nunca muestra tu correo."
        ),
      },
      {
        kind: "p",
        text: s(
          "Profile pages are marked noindex and listed as disallowed in robots.txt, so search engines do not index them or list them in results. The link still works for anyone you share it with.",
          "Las páginas de perfil llevan la marca noindex y aparecen como excluidas en robots.txt, así que los buscadores no las indexan ni las listan en sus resultados. El enlace sigue funcionando para cualquiera con quien lo compartas."
        ),
      },
      {
        kind: "p",
        text: s(
          "You can make the profile private in Settings at any time. A private profile and its certificates are hidden from everyone but you; anyone else who opens the link gets the same \u201cnot found\u201d page as an unknown handle. Turning the setting off again makes the page public immediately. Your leaderboard visibility is separate; both switches live in Settings.",
          "Puedes hacer el perfil privado en Ajustes cuando quieras. Un perfil privado y sus certificados quedan ocultos para todos menos para ti; cualquier otra persona que abra el enlace ve la misma página de \u00abno encontrado\u00bb que para un nombre de usuario desconocido. Si lo desactivas otra vez, la página vuelve a ser pública de inmediato. Tu visibilidad en la clasificación es independiente; ambos interruptores están en Ajustes."
        ),
      },

      {
        kind: "h2",
        text: s("Public content and community features", "Contenido público y funciones comunitarias"),
      },
      {
        kind: "ul",
        items: [
          s(
            "Weekly leaderboard: signed-in accounts appear by default with their display name, their handle if the profile is public, and their weekly XP. Hide yourself with the leaderboard switch in Settings at any time. Guests appear only after choosing a name, and can stop by not using one.",
            "Clasificación semanal: las cuentas con sesión aparecen por defecto con su nombre visible, su nombre de usuario si el perfil es público y su XP semanal. Ocúltate con el interruptor de la clasificación en Ajustes cuando quieras. Los invitados aparecen solo tras elegir un nombre, y pueden dejar de hacerlo no usando ninguno."
          ),
          s(
            "Questions and answers: your display name, a link to your profile if it is public, and the text you post are public. Please do not post personal information about yourself or anyone else.",
            "Preguntas y respuestas: tu nombre visible, un enlace a tu perfil si es público y el texto que publicas son públicos. No publiques información personal tuya ni de otras personas."
          ),
          s(
            "Showcase: the game name, description, link and display name in an accepted submission are public. A submission stays private until a human review accepts it.",
            "Vitrina: el nombre del juego, la descripción, el enlace y el nombre visible de un envío aceptado son públicos. Un envío permanece privado hasta que una revisión humana lo acepta."
          ),
          s(
            "Feedback: the text you send is stored on our server and filed as an issue in a private GitHub repository. It is not published on the site.",
            "Comentarios: el texto que envías se guarda en nuestro servidor y se archiva como incidencia en un repositorio privado de GitHub. No se publica en el sitio."
          ),
        ],
      },
      {
        kind: "p",
        text: s(
          "Anything you post publicly can be seen and copied by others, including search engines, even after you remove it from RoCourse. Please think before posting. To have content removed, use the controls in the site (profile visibility, leaderboard setting) or email us; we will remove content from our own pages and ask search engines to refresh their copies where we can.",
          "Todo lo que publicas públicamente pueden verlo y copiarlo otras personas, incluidos los buscadores, incluso después de que lo elimines de RoCourse. Piénsalo antes de publicar. Para que se elimine contenido, usa los controles del sitio (visibilidad del perfil, ajuste de la clasificación) o escríbenos; eliminaremos el contenido de nuestras páginas y pediremos a los buscadores que actualicen sus copias cuando podamos."
        ),
      },

      {
        kind: "h2",
        text: s("Third parties and international transfers", "Terceros y transferencias internacionales"),
      },
      {
        kind: "p",
        text: s(
          "We use these service providers, which process data only for the purposes listed:",
          "Usamos estos proveedores de servicios, que tratan datos solo para las finalidades indicadas:"
        ),
      },
      {
        kind: "ul",
        items: [
          s(
            "Vercel — hosting, Vercel Analytics, and Vercel Blob for submitted resource files.",
            "Vercel — alojamiento, Vercel Analytics y Vercel Blob para los archivos de recursos enviados."
          ),
          s(
            "Cloudflare — hosting, Cloudflare Web Analytics, and Cloudflare R2 for submitted resource files when that storage is configured.",
            "Cloudflare — alojamiento, Cloudflare Web Analytics y Cloudflare R2 para los archivos de recursos enviados cuando ese almacenamiento está configurado."
          ),
          s(
            "Neon — the hosted Postgres database that stores accounts, progress and leaderboard rows.",
            "Neon — la base de datos Postgres alojada que guarda cuentas, progreso y filas de la clasificación."
          ),
          s(
            "GitHub — private issues used to review feedback, resources and showcase submissions.",
            "GitHub — incidencias privadas usadas para revisar comentarios, recursos y envíos de la vitrina."
          ),
          s(
            "PurgoMalum — profanity screening of text before it is published.",
            "PurgoMalum — filtro de lenguaje obsceno del texto antes de publicarlo."
          ),
          s(
            "DiceBear — the avatar artwork. Our server fetches the image; your browser does not contact DiceBear.",
            "DiceBear — las imágenes de avatar. Nuestro servidor obtiene la imagen; tu navegador no contacta con DiceBear."
          ),
          s(
            "Throne — an optional donation link. It opens Throne's own site, which has its own privacy policy; we do not send it your account data.",
            "Throne — un enlace opcional para donar. Abre el sitio de Throne, que tiene su propia política de privacidad; no le enviamos los datos de tu cuenta."
          ),
        ],
      },
      {
        kind: "p",
        text: s(
          "RoCourse is hosted in North America. No region override is configured for the deployment, so Vercel serves the site from its default United States region, and our database is hosted in North America. Some of the other providers listed above may process data in the United States and in other countries outside your own. Where the law requires it, we rely on appropriate safeguards for those transfers, such as the Standard Contractual Clauses in the providers' data-processing terms.",
          "RoCourse se aloja en Norteamérica. El despliegue no tiene configurada ninguna región específica, por lo que Vercel sirve el sitio desde su región predeterminada de Estados Unidos, y nuestra base de datos está alojada en Norteamérica. Algunos de los demás proveedores indicados arriba pueden tratar datos en Estados Unidos y en otros países fuera del tuyo. Cuando la ley lo exige, nos apoyamos en garantías adecuadas para esas transferencias, como las Cláusulas Contractuales Tipo de los términos de tratamiento de datos de los proveedores."
        ),
      },
      {
        kind: "p",
        text: s(
          "Your password, email address and lesson progress are never sent to the moderation, avatar or donation services.",
          "Tu contraseña, tu correo y el progreso de tus lecciones nunca se envían a los servicios de moderación, avatares o donaciones."
        ),
      },
      { kind: "h3", text: s("Avatar credit", "Crédito de los avatares") },
      {
        kind: "p",
        text: s(
          "Profile pictures come from DiceBear's \u201cneutral\u201d avatar styles. Adventurer Neutral was created by Lisa Wischofsky, Big Ears Neutral by The Visual Team, and Croodles Neutral by Vijay Verma; those three are used under the Creative Commons Attribution 4.0 license (CC BY 4.0). Lorelei Neutral, Notionists Neutral, and Pixel Art Neutral are used under CC0 1.0, and Avataaars Neutral and Bottts Neutral under DiceBear's own terms, which permit personal and commercial use. The artwork itself is not modified — the site only picks one of the ready-made variants.",
          "Las imágenes de perfil proceden de los estilos de avatar \u00abneutral\u00bb de DiceBear. Adventurer Neutral fue creado por Lisa Wischofsky, Big Ears Neutral por The Visual Team y Croodles Neutral por Vijay Verma; esos tres se usan bajo la licencia Creative Commons Attribution 4.0 (CC BY 4.0). Lorelei Neutral, Notionists Neutral y Pixel Art Neutral se usan bajo CC0 1.0, y Avataaars Neutral y Bottts Neutral bajo los términos propios de DiceBear, que permiten el uso personal y comercial. La obra no se modifica: el sitio solo elige una de las variantes ya preparadas."
        ),
      },

      {
        kind: "h2",
        text: s("How long we keep data", "Cuánto tiempo conservamos los datos"),
      },
      {
        kind: "table",
        head: [s("Data", "Datos"), s("How long we keep it", "Cuánto tiempo lo conservamos")],
        rows: [
          [
            s(
              "Account details (display name, email, password hash, handle)",
              "Datos de la cuenta (nombre visible, correo, hash de la contraseña, identificador)"
            ),
            s("Until you delete your account.", "Hasta que elimines tu cuenta."),
          ],
          [
            s(
              "Profile choices (avatar, title, status, public-profile switch)",
              "Opciones de perfil (avatar, título, estado, interruptor de perfil público)"
            ),
            s(
              "Until you change them or delete your account.",
              "Hasta que las cambies o elimines tu cuenta."
            ),
          ],
          [
            s(
              "Synced progress and completed courses",
              "Progreso sincronizado y cursos completados"
            ),
            s(
              "Until you reset your progress or delete your account.",
              "Hasta que restablezcas tu progreso o elimines tu cuenta."
            ),
          ],
          [
            s(
              "Weekly leaderboard rows (accounts and guests)",
              "Filas de la clasificación semanal (cuentas e invitados)"
            ),
            s(
              "Account rows are kept for the weekly board's 26-week retention window and are removed when you delete your account; hiding yourself removes you from the board but keeps the row until then. Guest rows are not linked to an account and are removed on request.",
              "Las filas de cuentas se conservan durante la ventana de retención de 26 semanas de la tabla semanal y se eliminan cuando borras tu cuenta; ocultarte te retira de la tabla pero mantiene la fila hasta entonces. Las filas de invitados no están vinculadas a una cuenta y se eliminan a petición."
            ),
          ],
          [
            s(
              "Questions, answers and their notifications",
              "Preguntas, respuestas y sus notificaciones"
            ),
            s(
              "Until you ask us to remove them, or you delete your account.",
              "Hasta que nos pidas que las eliminemos, o hasta que borres tu cuenta."
            ),
          ],
          [
            s("Showcase entries", "Entradas de la vitrina"),
            s(
              "Until removed. Deleting your account does not remove an entry that was already published; email us to have one taken down.",
              "Hasta que se eliminen. Borrar tu cuenta no elimina una entrada ya publicada; escríbenos para retirarla."
            ),
          ],
          [
            s("Feedback and its server-side ticket", "Comentarios y su incidencia en el servidor"),
            s(
              "The ticket until you delete your account; the GitHub issue until the maintainer closes or deletes it.",
              "La incidencia hasta que borres tu cuenta; la incidencia de GitHub hasta que el mantenedor la cierre o la elimine."
            ),
          ],
          [
            s("Sign-in attempt counters", "Contadores de intentos de inicio de sesión"),
            s("15 minutes.", "15 minutos."),
          ],
          [
            s("Other rate-limit counters", "Otros contadores de límite de velocidad"),
            s("24 hours.", "24 horas."),
          ],
          [
            s("Session cookie", "Cookie de sesión"),
            s("Up to 30 days, or until you sign out.", "Hasta 30 días, o hasta que cierres sesión."),
          ],
          [
            s("Analytics", "Analítica"),
            s(
              "Aggregate only, retained by the analytics provider under its own policy.",
              "Solo agregada, conservada por el proveedor de analítica según su propia política."
            ),
          ],
        ],
      },

      {
        kind: "h2",
        text: s("Your rights and choices", "Tus derechos y opciones"),
      },
      {
        kind: "ul",
        items: [
          s(
            "Access and export: download a copy of your progress in Settings. For any other data, email us.",
            "Acceso y exportación: descarga una copia de tu progreso en Ajustes. Para cualquier otro dato, escríbenos."
          ),
          s(
            "Correct: change your display name in Settings. To correct your email or another detail, email us.",
            "Rectificación: cambia tu nombre visible en Ajustes. Para corregir tu correo u otro dato, escríbenos."
          ),
          s(
            "Delete: delete your account in Settings. This removes your account and the rows that belong to it. Progress saved in your browser stays on your device until you reset it.",
            "Supresión: elimina tu cuenta en Ajustes. Esto borra tu cuenta y las filas que le pertenecen. El progreso guardado en tu navegador permanece en tu dispositivo hasta que lo restablezcas."
          ),
          s(
            "Object or restrict: hide yourself from the leaderboard in Settings, or email us. We will stop processing based on legitimate interests unless we have overriding grounds, and we will explain any restriction.",
            "Oposición o limitación: ocúltate de la clasificación en Ajustes o escríbenos. Dejaremos de tratar con base en intereses legítimos salvo que tengamos motivos imperiosos, y te explicaremos cualquier limitación."
          ),
          s(
            "Withdraw consent: turn off your public profile, ask us to remove a guest leaderboard row, or ask us to remove content you published. Withdrawal does not affect processing that already happened.",
            "Retirada del consentimiento: desactiva tu perfil público, pídenos que eliminemos una fila de invitado de la clasificación o pídenos que eliminemos el contenido que publicaste. La retirada no afecta al tratamiento ya realizado."
          ),
          s(
            "Complain: you can lodge a complaint with your local data-protection authority. We would appreciate the chance to fix the issue first.",
            "Reclamación: puedes presentar una reclamación ante tu autoridad de protección de datos. Agradeceríamos la oportunidad de resolver el problema antes."
          ),
        ],
      },
      {
        kind: "p",
        text: s(
          "We respond to rights requests within one month. If a request is complex we will tell you and may extend it by up to two further months. Requests are free. We never sell your personal data.",
          "Respondemos a las solicitudes de derechos en el plazo de un mes. Si una solicitud es compleja, te lo diremos y podremos prorrogarla hasta dos meses más. Las solicitudes son gratuitas. Nunca vendemos tus datos personales."
        ),
      },

      { kind: "h2", text: s("Children", "Menores") },
      {
        kind: "p",
        text: s(
          "Accounts are for people aged 13 or older. We do not knowingly create accounts for children under 13, and we do not offer accounts to under-13s even with a parent's or guardian's permission, because we have no way to verify that permission. If you are under 13, you can still use the course as a guest without an account; please do not choose a leaderboard name or post in the community. If we learn that an account belongs to a child under 13, we will delete it and its data.",
          "Las cuentas son para personas de 13 años o más. No creamos conscientemente cuentas para menores de 13 años y no ofrecemos cuentas a menores de 13 ni siquiera con el permiso de un padre, madre o tutor, porque no podemos verificarlo. Si tienes menos de 13 años, puedes usar el curso como invitado sin cuenta; no elijas un nombre para la clasificación ni publiques en la comunidad. Si descubrimos que una cuenta pertenece a un menor de 13 años, la eliminaremos junto con sus datos."
        ),
      },

      {
        kind: "h2",
        text: s("Security and breach notification", "Seguridad y notificación de brechas"),
      },
      {
        kind: "p",
        text: s(
          "Passwords are hashed with bcrypt, the site is served over HTTPS, and authentication and abusive endpoints are rate-limited. No system is perfectly secure, so we keep the data we hold to a minimum and limit access to it.",
          "Las contraseñas se cifran con hash bcrypt, el sitio se sirve por HTTPS y los endpoints de autenticación y de riesgo tienen límites de velocidad. Ningún sistema es perfectamente seguro, así que mantenemos al mínimo los datos que guardamos y limitamos el acceso a ellos."
        ),
      },
      {
        kind: "p",
        text: s(
          "If a breach affects your personal data, we will notify you by a prominent notice on the site and, where we have an address on file and a working email channel, by email, and where the GDPR applies, notify the competent supervisory authority, without undue delay and within 72 hours of learning about it, explaining what happened and what we are doing about it. Our internal target for completing those notifications is also 72 hours.",
          "Si una brecha afecta a tus datos personales, te lo notificaremos mediante un aviso destacado en el sitio y, cuando tengamos una dirección registrada y un canal de correo operativo, por correo, y cuando se aplique el RGPD, avisaremos a la autoridad de control competente sin dilación indebida y en un plazo de 72 horas desde que la conozcamos, explicando qué ocurrió y qué estamos haciendo. Nuestro objetivo interno para completar esas notificaciones también es de 72 horas."
        ),
      },

      {
        kind: "h2",
        text: s("Changes to this policy", "Cambios en esta política"),
      },
      {
        kind: "p",
        text: s(
          "We may update this policy as the site changes. For material changes we will post a prominent notice on the site at least 14 days before the change takes effect and, as a best effort, email you if you have an account and we have an address on file, unless the law requires something faster. The \u201clast updated\u201d date always shows the current version. If the change needs your consent, we will ask for it separately.",
          "Podemos actualizar esta política a medida que cambia el sitio. Para cambios importantes publicaremos un aviso destacado en el sitio al menos 14 días antes de que entren en vigor y, como mejor esfuerzo, te enviaremos un correo si tienes cuenta y tenemos una dirección registrada, salvo que la ley exija algo más rápido. La fecha de \u00abúltima actualización\u00bb muestra siempre la versión vigente. Si el cambio requiere tu consentimiento, te lo pediremos por separado."
        ),
      },

      { kind: "h2", text: s("Contact", "Contacto") },
      {
        kind: "p",
        text: s(
          `Privacy questions and requests: ${EMAIL_LINK}. We aim to reply within five business days and will always answer a formal rights request within one month.`,
          `Preguntas y solicitudes de privacidad: ${EMAIL_LINK}. Procuramos responder en cinco días hábiles y siempre responderemos a una solicitud formal de derechos en el plazo de un mes.`
        ),
      },
      {
        kind: "p",
        text: s(
          `Copyright takedowns are handled separately: see the [takedown procedure](/terms#dmca) in our Terms of Service. The feedback button is fine for site bugs, but please use email for anything about your data.`,
          `Las retiradas por derechos de autor se gestionan por separado: consulta el [procedimiento de retirada](/terms#dmca) en nuestros Términos del servicio. El botón de comentarios sirve para fallos del sitio, pero usa el correo para cualquier asunto relacionado con tus datos.`
        ),
      },
    ],
  };
}

function buildTerms(locale: LegalLocale): LegalDoc {
  const s = (en: string, es: string) => (locale === "es" ? es : en);

  return {
    title: s("Terms of Service", "Términos del servicio"),
    lastUpdated: s("December 8, 2026", "8 de diciembre de 2026"),
    intro: s(
      "These terms cover your use of the RoCourse website and services. They are separate from the licence that covers the source code.",
      "Estos términos cubren tu uso del sitio y los servicios de RoCourse. Son independientes de la licencia que cubre el código fuente."
    ),
    blocks: [
      {
        kind: "p",
        text: s(
          "By using RoCourse you agree to these terms and to our [Privacy Policy](/privacy). If you do not agree, please do not use the site.",
          "Al usar RoCourse aceptas estos términos y nuestra [Política de privacidad](/privacy). Si no estás de acuerdo, no uses el sitio."
        ),
      },

      { kind: "h2", text: s("The short version", "La versión corta") },
      {
        kind: "ul",
        items: [
          s(
            "RoCourse is a free, interactive course. You can use it as a guest or with an account.",
            "RoCourse es un curso interactivo y gratuito. Puedes usarlo como invitado o con una cuenta."
          ),
          s(
            "Accounts are for people aged 13 or older. We do not offer accounts to under-13s, even with a parent's permission.",
            "Las cuentas son para personas de 13 años o más. No ofrecemos cuentas a menores de 13 años, ni siquiera con permiso de sus padres."
          ),
          s(
            "The source code is source-available under the PolyForm Strict License 1.0.0. These terms cover the hosted service; the licence and the terms are separate.",
            "El código fuente está disponible como source-available bajo la PolyForm Strict License 1.0.0. Estos términos cubren el servicio alojado; la licencia y los términos son independientes."
          ),
          s(
            "Only submit resources and showcase entries you have the right to share. You keep ownership and grant us the licence described below.",
            "Envía solo recursos y entradas de la vitrina que tengas derecho a compartir. Conservas la propiedad y nos concedes la licencia que se describe abajo."
          ),
          s(
            "Do not misuse the site.",
            "No hagas un uso indebido del sitio."
          ),
          s(
            "RoCourse is independent and is not affiliated with, endorsed by, or sponsored by Roblox Corporation.",
            "RoCourse es independiente y no está afiliado, respaldado ni patrocinado por Roblox Corporation."
          ),
        ],
      },

      { kind: "h2", text: s("Accounts", "Cuentas") },
      {
        kind: "ul",
        items: [
          s(
            "You must be at least 13 years old to create an account. We do not offer accounts to children under 13, with or without a parent's or guardian's permission. If you are under 13, use the course as a guest without an account.",
            "Debes tener al menos 13 años para crear una cuenta. No ofrecemos cuentas a menores de 13 años, con o sin permiso de un padre, madre o tutor. Si tienes menos de 13 años, usa el curso como invitado sin cuenta."
          ),
          s(
            "Give accurate information, keep your password secure, and you are responsible for activity on your account.",
            "Facilita información veraz, mantén tu contraseña segura y eres responsable de la actividad de tu cuenta."
          ),
          s(
            "You can change your display name in Settings, subject to a cooldown, and delete your account at any time in Settings.",
            "Puedes cambiar tu nombre visible en Ajustes, con un tiempo de espera, y eliminar tu cuenta cuando quieras en Ajustes."
          ),
          s(
            "We may suspend or close an account that breaks these terms. Where we can, we will tell you why.",
            "Podemos suspender o cerrar una cuenta que incumpla estos términos. Cuando podamos, te diremos por qué."
          ),
        ],
      },

      { kind: "h2", text: s("The service", "El servicio") },
      {
        kind: "p",
        text: s(
          "RoCourse is free and provided as it is. We may add, change or remove features, and we may suspend the service for maintenance or because of something outside our control. We do not guarantee that any lesson, activity or feature stays available, and we do not guarantee a particular learning outcome. The course is educational content, not professional advice.",
          "RoCourse es gratuito y se ofrece tal como está. Podemos añadir, cambiar o retirar funciones, y suspender el servicio por mantenimiento o por causas ajenas a nosotros. No garantizamos que una lección, actividad o función siga disponible, ni garantizamos un resultado de aprendizaje concreto. El curso es contenido educativo, no asesoramiento profesional."
        ),
      },
      {
        kind: "p",
        text: s(
          "Donations are optional. The donation link in the footer opens Throne's own site; a donation is not payment for the service, does not unlock any feature, and is handled by Throne under its own terms and privacy policy.",
          "Las donaciones son opcionales. El enlace de donación del pie de página abre el sitio de Throne; una donación no es un pago por el servicio, no desbloquea ninguna función y la gestiona Throne bajo sus propios términos y política de privacidad."
        ),
      },

      {
        kind: "h2",
        text: s("Source code licence and these terms", "Licencia del código y estos términos"),
      },
      {
        kind: "p",
        text: s(
          "The RoCourse source code and course content are licensed under the [PolyForm Strict License 1.0.0](https://polyformproject.org/licenses/strict/1.0.0), reproduced in the LICENSE file. That licence governs copying, modifying and distributing the code and content. These terms govern your use of the hosted service. If the two appear to conflict about the code itself, the licence controls; about the service, these terms control.",
          "El código fuente y el contenido del curso de RoCourse están licenciados bajo la [PolyForm Strict License 1.0.0](https://polyformproject.org/licenses/strict/1.0.0), reproducida en el archivo LICENSE. Esa licencia regula la copia, modificación y distribución del código y del contenido. Estos términos regulan tu uso del servicio alojado. Si ambos parecen entrar en conflicto sobre el código, prevalece la licencia; sobre el servicio, prevalecen estos términos."
        ),
      },
      {
        kind: "p",
        text: s(
          "The in-browser Luau playground includes a build of Luau, which is MIT-licensed (Copyright (c) 2019-2025 Roblox Corporation; Copyright (c) 1994-2019 Lua.org, PUC-Rio). The licence text is included with the bundled files.",
          "El playground de Luau en el navegador incluye una compilación de Luau, con licencia MIT (Copyright (c) 2019-2025 Roblox Corporation; Copyright (c) 1994-2019 Lua.org, PUC-Rio). El texto de la licencia se incluye con los archivos empaquetados."
        ),
      },
      {
        kind: "p",
        text: s(
          "Third-party notices for the dependencies we ship are in the NOTICE file.",
          "Los avisos de terceros de las dependencias que distribuimos están en el archivo NOTICE."
        ),
      },

      {
        kind: "h2",
        text: s("User submissions", "Envíos de usuarios"),
      },
      {
        kind: "p",
        text: s(
          "When you submit a resource, a showcase entry, a question, an answer or feedback, you keep ownership of what you wrote.",
          "Cuando envías un recurso, una entrada de la vitrina, una pregunta, una respuesta o un comentario, conservas la propiedad de lo que escribiste."
        ),
      },
      {
        kind: "p",
        text: s(
          "By submitting, you grant us a worldwide, non-exclusive, royalty-free licence to host, store, reproduce, display, distribute within the site and its feeds, review, format, archive and remove your submission, for as long as we keep it. This licence ends when the submission and any archive copies are deleted, except for copies we must keep for legal or backup purposes.",
          "Al enviar contenido nos concedes una licencia mundial, no exclusiva y libre de regalías para alojar, almacenar, reproducir, mostrar, distribuir dentro del sitio y sus canales, revisar, formatear, archivar y eliminar tu envío, mientras lo conservemos. Esta licencia termina cuando se eliminan el envío y sus copias de archivo, salvo las copias que debamos conservar por motivos legales o de respaldo."
        ),
      },
      {
        kind: "p",
        text: s(
          "You represent that you own the submission or have the rights to share it, and that it does not infringe anyone else's rights or break the law. Do not submit personal information about other people without their permission.",
          "Declaras que el envío es tuyo o que tienes derechos para compartirlo, y que no infringe los derechos de nadie ni incumple la ley. No envíes información personal de otras personas sin su permiso."
        ),
      },
      {
        kind: "p",
        text: s(
          "We review submissions before publishing and may reject, edit for formatting, or remove any submission at any time. We do not pay for submissions.",
          "Revisamos los envíos antes de publicarlos y podemos rechazar, editar por formato o eliminar cualquier envío en cualquier momento. No pagamos por los envíos."
        ),
      },

      { kind: "h2", id: "dmca", text: s("Copyright takedowns (DMCA)", "Retiradas de derechos de autor (DMCA)") },
      {
        kind: "p",
        text: s(
          `If you believe content on RoCourse infringes your copyright, send a written notice to ${DMCA_LINK} with the subject \u201cDMCA notice\u201d. Include:`,
          `Si crees que contenido de RoCourse infringe tus derechos de autor, envía un aviso por escrito a ${DMCA_LINK} con el asunto \u00abDMCA notice\u00bb. Incluye:`
        ),
      },
      {
        kind: "ul",
        items: [
          s(
            "Your physical or electronic signature.",
            "Tu firma física o electrónica."
          ),
          s(
            "Identification of the copyrighted work you say is infringed.",
            "La identificación de la obra protegida que consideras infringida."
          ),
          s(
            "The exact URL or enough detail for us to find the material.",
            "La URL exacta o suficiente detalle para que encontremos el material."
          ),
          s(
            "Your name, address, telephone number and email address.",
            "Tu nombre, dirección, teléfono y correo electrónico."
          ),
          s(
            "A statement that you have a good-faith belief the use is not authorised by the copyright owner, its agent or the law.",
            "Una declaración de que crees de buena fe que el uso no está autorizado por el titular de los derechos, su agente o la ley."
          ),
          s(
            "A statement, under penalty of perjury, that the information in your notice is accurate and that you are the copyright owner or authorised to act for them.",
            "Una declaración, bajo pena de perjurio, de que la información del aviso es exacta y de que eres el titular de los derechos o estás autorizado para actuar en su nombre."
          ),
        ],
      },
      {
        kind: "p",
        text: s(
          "We will review the notice and remove or disable access to the material expeditiously where that is appropriate. We may tell the person who posted it and give them a chance to send a counter-notice.",
          "Revisaremos el aviso y retiraremos o bloquearemos el acceso al material con prontitud cuando proceda. Podemos avisar a quien lo publicó y darle la oportunidad de enviar una contranotificación."
        ),
      },
      {
        kind: "p",
        text: s(
          "A counter-notice must include your own contact details and signature, identify the removed material and where it appeared, state under penalty of perjury that you have a good-faith belief it was removed by mistake or misidentification, and consent to the jurisdiction of a court where the operator is established. If we receive a valid counter-notice, we may restore the material after 10 business days unless the claimant tells us they have filed a lawsuit.",
          "Una contranotificación debe incluir tus datos de contacto y tu firma, identificar el material retirado y dónde aparecía, declarar bajo pena de perjurio que crees de buena fe que se retiró por error o identificación equivocada, y aceptar la jurisdicción de un tribunal del lugar donde está establecido el operador. Si recibimos una contranotificación válida, podemos restaurar el material tras 10 días hábiles salvo que el reclamante nos informe de que ha presentado una demanda."
        ),
      },
      {
        kind: "p",
        text: s(
          "We will terminate the accounts of repeat infringers. Knowingly making a false notice or counter-notice can make you liable for damages, including costs and legal fees, under applicable law.",
          "Cancelaremos las cuentas de infractores reincidentes. Presentar a sabiendas un aviso o una contranotificación falsos puede hacerte responsable de daños, incluidos costes y honorarios legales, conforme a la ley aplicable."
        ),
      },
      {
        kind: "p",
        text: s(
          "This is our copyright takedown channel. For other complaints (privacy, abuse, impersonation), email the same address with a clear subject line.",
          "Este es nuestro canal de retirada por derechos de autor. Para otras reclamaciones (privacidad, abuso, suplantación), escribe a la misma dirección con un asunto claro."
        ),
      },
      // TODO(owner): registering a designated agent with the US Copyright Office
      // (legal name and address required; $6, every 3 years) is what makes the
      // section 512 safe harbour available.

      { kind: "h2", text: s("Certificate", "Certificado") },
      {
        kind: "p",
        text: s(
          "The completion certificate acknowledges that you finished the course. It is not an accredited credential, diploma or qualification.",
          "El certificado de finalización reconoce que has terminado el curso. No es una credencial acreditada, un diploma ni una titulación."
        ),
      },

      { kind: "h2", text: s("Acceptable use", "Uso aceptable") },
      {
        kind: "p",
        text: s(
          "Do not break, overload or disrupt the site or its services; scrape it abusively; upload malware; impersonate someone; or use it to spam, harass or post infringing or illegal content. We may remove content and suspend access when these rules are broken.",
          "No rompas, sobrecargues ni interrumpas el sitio o sus servicios; no lo rastrees de forma abusiva; no subas malware; no suplantes a nadie; y no lo uses para enviar spam, acosar o publicar contenido infractor o ilegal. Podemos retirar contenido y suspender el acceso cuando se incumplen estas reglas."
        ),
      },

      { kind: "h2", text: s("No warranty", "Sin garantía") },
      {
        kind: "p",
        text: s(
          "The site and all content are provided \u201cas is\u201d and \u201cas available\u201d, without warranties of any kind, express or implied, including fitness for a particular purpose and non-infringement. We do not warrant that the site will be uninterrupted or error-free, or that the course will meet your goals. Nothing in these terms excludes a warranty or right that cannot be excluded by law.",
          "El sitio y todo su contenido se ofrecen \u00abtal cual\u00bb y \u00absegún disponibilidad\u00bb, sin garantías de ningún tipo, expresas o implícitas, incluida la idoneidad para un fin concreto y la no infracción. No garantizamos que el sitio esté siempre disponible ni libre de errores, ni que el curso cumpla tus objetivos. Nada en estos términos excluye una garantía o un derecho que la ley no permita excluir."
        ),
      },

      { kind: "h2", text: s("Limitation of liability", "Limitación de responsabilidad") },
      {
        kind: "p",
        text: s(
          "To the maximum extent permitted by law, we are not liable for indirect, incidental, special, consequential or punitive damages, or for lost data, lost profits or lost opportunities, arising out of or relating to the service or these terms.",
          "En la máxima medida permitida por la ley, no somos responsables de daños indirectos, incidentales, especiales, consecuentes o punitivos, ni de la pérdida de datos, beneficios u oportunidades, que deriven del servicio o de estos términos."
        ),
      },
      {
        kind: "p",
        text: s(
          "Our total liability for all claims arising out of or relating to the service or these terms will not exceed the greater of (a) the amount you paid us in the twelve months before the event giving rise to the claim and (b) USD 50.",
          "Nuestra responsabilidad total por todas las reclamaciones derivadas del servicio o de estos términos no superará la mayor de estas cantidades: (a) lo que nos hayas pagado en los doce meses anteriores al hecho que originó la reclamación y (b) 50 USD."
        ),
      },
      {
        kind: "p",
        text: s(
          "Nothing in these terms limits liability that cannot be limited by law, including liability for fraud, wilful misconduct, death or personal injury caused by negligence, or your mandatory consumer rights.",
          "Nada en estos términos limita la responsabilidad que la ley no permite limitar, incluida la responsabilidad por fraude, dolo, muerte o lesiones personales causadas por negligencia, o tus derechos imperativos como consumidor."
        ),
      },

      { kind: "h2", text: s("Indemnity", "Indemnización") },
      {
        kind: "p",
        text: s(
          "To the extent permitted by law, you agree to indemnify and hold us harmless from claims, damages, losses and reasonable legal costs that arise from your submissions, your breach of these terms, or your infringement of another person's rights. We will tell you promptly about a claim and may take part in the defence. You may not settle a claim in a way that admits fault on our behalf without our consent.",
          "En la medida permitida por la ley, aceptas indemnizarnos y mantenernos indemnes frente a reclamaciones, daños, pérdidas y costes legales razonables que deriven de tus envíos, de tu incumplimiento de estos términos o de la infracción de derechos de otra persona. Te informaremos sin demora de cualquier reclamación y podremos participar en la defensa. No puedes resolver una reclamación admitiendo culpa nuestra sin nuestro consentimiento."
        ),
      },

      { kind: "h2", text: s("Termination", "Terminación") },
      {
        kind: "p",
        text: s(
          "You can stop using the service at any time, and you can delete your account in Settings. We may suspend or terminate your access if you materially breach these terms, if the law requires it, or if your use threatens the service or other people. Where practical, we will tell you why first.",
          "Puedes dejar de usar el servicio cuando quieras y eliminar tu cuenta en Ajustes. Podemos suspender o terminar tu acceso si incumples gravemente estos términos, si la ley lo exige o si tu uso amenaza el servicio o a otras personas. Cuando sea posible, te diremos antes por qué."
        ),
      },
      {
        kind: "p",
        text: s(
          "When your account is deleted, the sections that by their nature should survive do: your submission licence for content that remains, intellectual property, disclaimers, limitation of liability, indemnity and governing law.",
          "Cuando se elimina tu cuenta, sobreviven las secciones que por su naturaleza deben hacerlo: la licencia sobre el contenido que permanece, la propiedad intelectual, las exenciones de garantía, la limitación de responsabilidad, la indemnización y la ley aplicable."
        ),
      },

      {
        kind: "h2",
        text: s("Governing law and disputes", "Ley aplicable y conflictos"),
      },
      {
        kind: "p",
        text: s(
          "These terms are governed by the laws of the State of Delaware, United States, without regard to conflict-of-law rules. The exclusive place for any dispute arising out of or relating to these terms or the service is the state and federal courts located in Delaware, except that either party may seek relief in any court for infringement or misuse of intellectual property.",
          "Estos términos se rigen por las leyes del Estado de Delaware, Estados Unidos, sin atender a las normas de conflicto de leyes. El lugar exclusivo para cualquier conflicto derivado de estos términos o del servicio son los tribunales estatales y federales situados en Delaware, salvo que cualquiera de las partes pueda solicitar medidas en cualquier tribunal por infracción o uso indebido de propiedad intelectual."
        ),
      },
      {
        kind: "p",
        text: s(
          "Before starting a formal claim, please email us and give us 30 days to try to resolve the issue informally.",
          "Antes de iniciar una reclamación formal, escríbenos y danos 30 días para intentar resolver el asunto de forma amistosa."
        ),
      },

      { kind: "h2", text: s("Changes to these terms", "Cambios en estos términos") },
      {
        kind: "p",
        text: s(
          "We may update these terms. For material changes we will post a prominent notice on the site at least 14 days before they take effect and, as a best effort, email you if you have an account and we have an address on file, unless the law requires a faster change. If you do not agree, stop using the service and delete your account. Continuing to use the service after the changes take effect means you accept them.",
          "Podemos actualizar estos términos. Para cambios importantes publicaremos un aviso destacado en el sitio al menos 14 días antes de que entren en vigor y, como mejor esfuerzo, te enviaremos un correo si tienes cuenta y tenemos una dirección registrada, salvo que la ley exija algo más rápido. Si no estás de acuerdo, deja de usar el servicio y elimina tu cuenta. Seguir usando el servicio después de que entren en vigor implica que los aceptas."
        ),
      },

      { kind: "h2", text: s("Contact", "Contacto") },
      {
        kind: "p",
        text: s(
          `Questions about these terms: ${EMAIL_LINK}. Copyright takedowns: see the [takedown procedure](/terms#dmca).`,
          `Preguntas sobre estos términos: ${EMAIL_LINK}. Retiradas por derechos de autor: consulta el [procedimiento de retirada](/terms#dmca).`
        ),
      },
      { kind: "h2", text: s("Not affiliated with Roblox", "Sin afiliación con Roblox") },
      {
        kind: "p",
        text: s(
          "Roblox, Roblox Studio and Luau are properties of Roblox Corporation. Luau is used under its MIT licence. RoCourse is an independent educational project. It is not affiliated with, endorsed by, or sponsored by Roblox Corporation.",
          "Roblox, Roblox Studio y Luau son propiedades de Roblox Corporation. Luau se usa bajo su licencia MIT. RoCourse es un proyecto educativo independiente. No está afiliado, respaldado ni patrocinado por Roblox Corporation."
        ),
      },
      {
        kind: "p",
        text: s(
          `Terms version: ${TERMS_VERSION}.`,
          `Versión de los términos: ${TERMS_VERSION}.`
        ),
      },
    ],
  };
}

export function getPrivacyDoc(locale: string): LegalDoc {
  return buildPrivacy(locale === "es" ? "es" : "en");
}

export function getTermsDoc(locale: string): LegalDoc {
  return buildTerms(locale === "es" ? "es" : "en");
}
