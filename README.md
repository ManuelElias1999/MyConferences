# MyConferences

Plataforma de eventos online que se recorren como un evento real, pensada sobre todo para charlas de tecnología. Las empresas crean sus eventos con la temática que quieran, su agenda y los logos de sus patrocinadores. Los asistentes llegan a una recepción, le dicen el número del evento a quien atiende en Entradas y entran a un recinto grande con pasillos, salas, anuncios y gente conversando, y el auditorio principal con su propia entrada. Cada temática tiene un plano distinto. Para escuchar una charla hay que caminar hasta su sala; al entrar, el personaje se sienta y se ve lo que comparte el ponente.

La estética es de bloques: personajes cuadrados, muebles cuadrados y una interfaz de esquinas rectas.

## Cómo funciona

### Cuentas

- **Para entrar hace falta una cuenta**: no hay invitados. Lo primero que se ve es la pantalla para iniciar sesión o crear la cuenta (correo, contraseña y nombre del personaje).
- Al crearla llega por correo un **código de 6 números** que hay que escribir para confirmar el correo; sin confirmarlo no se entra a la recepción ni a los eventos. El código vence a los 15 minutos, admite 5 intentos y se puede pedir otro. Así nadie puede usar un correo ajeno para entrar a un evento privado.
- **¿Olvidaste tu contraseña?**: en la pantalla de entrada se pide un código por correo y con él se elige una contraseña nueva (y se entra). No revela si un correo tiene cuenta.
- La administración son los correos de `ADMIN_EMAILS` o de `server/data/admins.txt` (uno por línea), que se leen al arrancar el servidor. Ve el botón **Administración**, con todas las cuentas y el plan de cada una.

### Planes

Todas las cuentas empiezan con el plan **Gratis** (la administración, con **Pro**). Arriba, el botón **Plan …** abre la página de planes con la tabla completa; desde ahí se pide otro plan con «Lo quiero» y la administración lo ve marcado en su panel, donde puede asignar el plan de forma manual. Los planes mensuales también se pueden pagar con la wallet integrada cuando está configurado el cobro de Testnet. Los límites los aplica el servidor (están en `shared/plans.ts`):

| | Gratis | Inicial | Comunidad | Pro | Evento Empresarial |
|---|---|---|---|---|---|
| Precio | US$0 | US$30/mes | US$75/mes | US$200/mes | Desde US$450 por evento |
| Participantes a la vez por evento | 30 | 50 | 100 | 200 | 200 a 1000 |
| Eventos | 1 de prueba | 2 por mes | 4 por mes | Sin límite | Según contrato |
| Charlas y meetups | Hasta 12 h | Hasta 3 días | Hasta 3 días | Hasta 3 días | Hasta 3 días |
| Hackathon | — | Hasta 3 días | Hasta 7 días (máx. 2 por mes) | Hasta 7 días | Hasta 7 días |
| Espacio permanente | — | — | 1 | 3 | 3 |
| Temáticas | Tecnológica, minimalista, jardín | Todas | Todas | Todas | Todas |
| Evento privado | — | ✔ | ✔ | ✔ | ✔ |
| Organizadores / mentores | 3 / — | 5 / 3 | 13 / 15 | 25 / sin límite | Sin límite |
| Sponsors | — | 3 | 10 | Sin límite | Sin límite |
| Logo propio | — | — | ✔ | ✔ | ✔ |

- Las temáticas **Stellar** y **Starmaker (oficinas)** son exclusivas de la comunidad Stellar, sea cual sea el plan: en Administración se marca qué cuentas son de la comunidad («Comunidad Stellar»). La administración las puede usar siempre.
- En el panel, lo que el plan no incluye se ve en gris, punteado y con un candado que dice desde qué plan está (o «Exclusiva de la comunidad Stellar»).
- La agenda de cada sala se arma ahí mismo: cada charla con su nombre, quién la da, el día y de qué hora a qué hora. Si termina antes de empezar o queda fuera del horario del evento, se avisa en la misma fila (y el servidor no la acepta).
- Cada evento tiene **fecha de inicio y duración**, o es un **espacio permanente** (siempre abierto, como las oficinas Starmaker). En los eventos con horario, solo la cuenta organizadora puede entrar desde 30 minutos antes. Las demás personas entran a la hora de inicio. Cinco minutos antes del cierre aparece un aviso dentro del evento y, al terminar, todos vuelven a recepción.
- Cada hackathon cuenta como 1 evento del mes; los espacios permanentes no cuentan. Un evento cerrado sigue contando para su mes.
- Cada evento puede fijar su cupo de participantes simultáneos dentro del límite del plan. Al llenarse, la recepcionista bloquea nuevos participantes hasta que se libere un lugar. La organización, el equipo, los ponentes registrados por correo y los representantes de patrocinadores no ocupan cupo. Los eventos de ejemplo usan el tope de Pro.
- Los eventos creados antes de los planes no tienen fecha: siguen siempre abiertos y no cuentan entre los del mes.

### Wallet y pagos en Stellar Testnet

Al confirmar el correo, el navegador genera una wallet y guarda en la cuenta una copia cifrada. Se desbloquea con la contraseña que se usó al crearla, incluso desde otro dispositivo. Restablecer la contraseña de inicio de sesión no cambia la de la wallet.

Para habilitar el cobro, configura `STELLAR_NETWORK=testnet`, `STELLAR_RECEIVER` con la cuenta receptora de Testnet y, si usas un emisor de pruebas propio, `USDC_ISSUER`. La cuenta receptora debe aceptar el USDC de ese emisor. En **Wallet**, habilita el activo con Friendbot y envía USDC de prueba del mismo emisor a la dirección que se muestra. Friendbot aporta XLM de prueba para activar la cuenta y pagar la reserva y las comisiones.

En **Planes**, puedes activar o renovar un plan mensual con el saldo. En la tienda, puedes pagar una prenda con la misma wallet. El navegador firma y el servidor comprueba la transacción antes de habilitar el plan o la prenda. Trabaja con fondos de prueba durante el piloto.

### Mi personaje: apariencia y ropa

**Mi personaje** tiene dos pestañas. En **Apariencia** se elige piel, peinado, color de pelo y barba (corta, bigote o completa). En **Ropa** se viste el personaje por partes que se combinan entre sí: arriba, abajo, zapatos, cabeza, lentes y espalda. El botón **Tienda** abre directo la ropa.

- **Gratis, del color que quieras:** polera, camisa, buzo, pantalón, shorts, falda, zapatillas, botas, gorro de lana, lentes y mochila.
- **Especiales, con USDC en Stellar** (se compran una vez y quedan para siempre): saco de smoking (3), traje espacial (4), saco dorado (4), traje de superhéroe (3), armadura (4), buzo hacker (2); pantalón de smoking, espacial y grebas (2 c/u); zapatos de charol (1) y botas espaciales (2); sombrero de copa (3), corona (5), vaquero (2), de mago (2) y casco de astronauta (4); lentes de sol (1) y visor futurista (2); capa de cualquier color (3), mochila cohete (4) y mochila de oxígeno (2).
- Todo se combina: por ejemplo, el casco de astronauta con el smoking.
- Las prendas especiales se pueden **probar** en la vista previa. Para guardar el personaje con una que no compraste, aparece el botón para comprarla ahí mismo. El servidor solo deja usar las prendas compradas; la administración tiene todas, para probar.
- **Cómo se paga:** cada compra crea un pedido con un memo único (por ejemplo `MC-736B304FE9`). Se manda el monto en USDC a la cuenta de la plataforma con ese memo, desde cualquier wallet (o con «Abrir en mi wallet», un enlace SEP-7). El servidor revisa en Horizon cada pocos segundos y, cuando llega el pago, la prenda pasa a ser de quien la compró. Cada pago sirve para un solo pedido, y el pedido vence a la hora.
- **Modo de prueba:** sin `STELLAR_RECEIVER` y fuera de producción, el pago se simula con un botón. En producción sin esa variable, la tienda queda cerrada.
- Los personajes y compras del sistema anterior (un traje entero en una sola pieza) se convierten solos a las prendas nuevas.

### Para las empresas

- Con permiso para crear eventos, el botón **＋ Crear evento** aparece arriba. La primera vez pide el nombre de la organización con la que se firman los eventos; luego abre el panel en «Nuevo evento».
- En el panel (**Mis eventos**) se configura cada evento:
  - nombre y descripción;
  - **temática** del recinto: tecnológica, minimalista, rústica, medieval, jardín, **Stellar** o **Hackathon**, con vista previa del recinto completo;
  - **acceso**: privado (solo los correos de la lista) o abierto;
  - **salas y agenda**: el **auditorio principal** y entre **8 y 16 salas** (las primeras ocho van en la planta baja y las demás en el piso de arriba), cada una con su color, su **código de ponente** y sus charlas (título, ponente, hora de inicio y duración). Cada sala tiene una distribución distinta: aula, teatro en abanico, anfiteatro en U o sala ancha, y puede tener **su propia temática** (por ejemplo, una sala Stellar dentro de un evento tecnológico);
  - **logo del evento**: aparece en la pantalla gigante del lobby (si no hay logo, se muestra el nombre);
  - **patrocinadores**: logos en PNG, JPG o WebP con su sitio web opcional y un texto corto sobre lo que ofrecen. Rotan en las pantallas del recinto y de cada sala, y cada uno tiene su **stand**.
- Cada evento recibe un **número** para compartir con los invitados. La empresa siempre puede entrar a su propio evento con «Visitar mi evento», y también puede cerrarlo: quien esté dentro vuelve a recepción.

### Para los asistentes

- **Recepción**: el lobby de un cowork moderno, bajo el letrero «RECEPCIÓN». Todo el fondo es una tarima de madera con **tres puestos de atención**, cada uno con su mostrador, su cartel colgante, su color y su fila (alfombra entre cordones). Detrás de los mostradores solo están quienes atienden.
  - **Entradas** (Lucía, celeste, al medio): le dices el número del evento o lo eliges de una lista con su estado: abierto y cuánta gente hay, lleno, cuándo abre. Aparecen los eventos abiertos al público y los privados en los que estás invitado o eres del equipo («Tu evento»).
  - **Organizadores** (Mateo, naranja): muestra tu plan y lleva a crear un evento, a «Mis eventos» o a los planes.
  - **Ayuda** (Sofía, verde): preguntas frecuentes (cómo moverse, hablar, entrar a un evento, compartir pantalla, crear un evento, permisos del micrófono).
  - Apenas pisas la tarima, delante de los puestos, aparece «X hablar con Lucía (entradas)»: te atiende quien está en el puesto más cercano. Si estás cerca, cada una te dice algo de vez en cuando. Alrededor: escritorios, sala de reuniones vidriada, sala de estar y café.
- **Recinto del evento**: cada temática tiene su propio plano y dos pisos. En la planta baja están el auditorio principal y ocho salas; arriba, hasta ocho salas más y una terraza. En el lobby hay una **pantalla gigante con el logo del evento**, y en todos los planos hay espacios para charlar y descansar:
  - **Tecnológica (campus de innovación en L)**: se entra abajo a la izquierda y se sube por un **bulevar**; arriba, la **calle principal** cruza todo el campus hasta el auditorio, al fondo a la derecha. Dentro de la L: el **parque central con un lago**, el **demo hall** (stands y estaciones para probar productos: escritorios, realidad virtual, impresora 3D, hologramas y robots), la **cafetería** y la **game zone**, conectados entre sí. Las salas van de a dos: dos parejas sobre la calle principal, una en el bulevar y otra al final de la calle. Arriba, sky lounge y zona chill.
  - **Medieval (castillo)**: se entra por la **puerta de la muralla** y un **camino de ronda** rodea todo el castillo y encierra el **patio de armas** (muñecos de práctica, pozos, mesas de estrategia), al que se entra por los cuatro lados. Arriba, el **gran salón** (auditorio) y el **mercado** con sus puestos contra la muralla; a un lado el **huerto de hierbas**, al otro la **taberna**. Las salas son **torres**: en la muralla oeste, en la este (más abajo), sobre la ronda norte y frente al patio, con estandartes y antorchas. Arriba, la **azotea** con almenas, catalejos, braseros y su jardín.
  - **Jardín (jardín botánico al aire libre)**: casi todo es parque abierto. Un sendero de piedra sube desde la entrada (abajo a la derecha) hasta el **gran pabellón** (auditorio). Las salas están en **cuatro pabellones sueltos** repartidos por el parque, con un **lago** en el medio; además, el **invernadero** con los stands, un **prado de pícnic**, un **laberinto de flores** con fuente y un **café** junto a la entrada. Arriba, el mirador.
  - **Minimalista (galería de arte)**: se entra por el **foyer** (con un café chico) y se llega a la **nave**, una galería larga y blanca con obras en las paredes, esculturas y bancos, que cruza el edificio hasta el auditorio. Debajo, el **patio de esculturas** (con fuente) y la **biblioteca** (estantes, sillones, ajedrez), conectados entre sí. Las salas son cubos de color: dos parejas sobre la nave, una al fondo y otra en el foyer. Arriba, terraza y biblioteca.
  - **Rústica (pueblo)**: la **calle mayor** sube desde la entrada hasta la **plaza del pueblo** (fuente, bancos, árboles), con el **salón del pueblo** (auditorio) en su lado norte. De la plaza sale la **calle del mercado** con los puestos, y de ella se sube a la **huerta** de frutales. Abajo, a cada lado de la calle mayor, la **taberna** (con su fuego) y el **granero** de juegos. Las salas van de a dos: en la plaza, junto al salón, sobre el mercado y al final de él. Arriba, un altillo con terraza.
  - **Stellar (hub espacial)**: paredes negras con línea amarilla, techos con estrellas, cohetes y constelaciones. Armado como el hackathon: una **avenida principal** de la entrada al auditorio, cruzada por **dos avenidas** (la de abajo solo hacia el este). A propósito **no es simétrico**: al oeste, una gran **Expo Stellar** que ocupa todo el alto, abierta de par en par a la avenida principal y llena de stands (contra la pared y en dos filas sueltas, corridas entre sí), con el **Café Ancla** abajo; al este, la avenida de abajo con el **nodo de juegos** y el **Galaxy Lounge**, más chicos y corridos. Las 8 salas van **de a dos en cuatro puntos lejanos**: sobre la avenida de arriba (oeste y este), una pareja que da a la expo y otra en la punta este. Cada sala es un edificio de su color con un camino teñido desde la entrada. Unos pocos stands más van contra la pared norte de las avenidas, y en las calles hay cohetes, constelaciones, telescopios, robots, tótems y el cartel gigante de Stellar. Arriba está la estación orbital.
  - **Starmaker (oficinas, un solo piso)**: las oficinas de una comunidad, pensadas para la reunión semanal de los embajadores de Stellar en LATAM. Tiene **una sola sala**, la principal (por ejemplo, **Sala Stellar**), derecho desde la entrada: al frente, una **tarima** elevada que ocupa todo el ancho, con una **pantalla grande** detrás: su borde no se cruza, se sube **solo por los escalones de los costados**. Mirando hacia ella hay **100 asientos** (5 filas de 20; al pararte en uno, te sientas). Todos en la sala se escuchan, pero **solo quien está parado en la tarima puede compartir pantalla**: lo que comparte se ve en la pantalla grande del plano y, mientras alguien está arriba, se lo escucha fuerte y al público más bajo. Puede subir un equipo entero a presentar mientras el resto mira desde los asientos, y al bajar se deja de compartir. A su izquierda, **ocho salas chiquitas** en dos filas: apenas cruzas la puerta ya estás en su conversación. A su derecha, el **salón de mentores** y, más allá, el **Salón BAF**, con la puerta directo sobre el pasillo. Quien organiza (⭐) ve en la barra lateral **«🎲 Repartir al azar»**: elige en cuántas salas y el sistema mueve a quienes están en la sala principal, mezclados, a esas salas (a cada uno le avisa «Te tocó la Sala 3»); con **«📣 Traer a todos de vuelta»** vuelven todos. Abajo: un **cowork** con mesas de 2, 3, 4, 5 y 6 lugares bien separadas y una **sala de estudio** amplia, con sus mesas separadas, donde cada mesa es su propia conversación; un **karaoke** con su escenario, micrófono y pantalla para la letra (quien canta en el micrófono se escucha fuerte y el resto más bajo) y una **sala de juegos** que, como el café, no tiene conversación de toda la sala; **café**, **descanso** y **patio**. Sin stands.
  - **Hackathon (tecnológico, para 100 a 500 personas)**: paredes azul noche con luces cian y magenta y pantallas con la cuenta regresiva. Está armado como un pequeño barrio: una **calle principal** que va de la entrada (abajo) al auditorio (arriba), cruzada por **dos calles**:
    - las calles son anchas y tienen vida: robots, drones que vuelan, hologramas, estaciones de realidad virtual, impresoras 3D, un photobooth para sacarse una foto con el hashtag del evento, cargadores, grupos de gente charlando, la **cuenta regresiva en el centro** del recinto y la pantalla del evento en la entrada (pantallas holográficas que flotan, sin patas), carteles gigantes con **Stellar** y los patrocinadores en cada cruce de calles, tótems con los logos de los patrocinadores y columnas de luz, sin cortar el paso. En las paredes hay **pantallas con código en movimiento** y pantallas de patrocinadores, y cada sala de equipos tiene su pantalla de código y su pizarra;
    - en cada cruce, una **sala de equipos** de 64 personas (4 mesas de 6, 6 de 4 y 8 de 2) con **su cafetería y su zona de juegos** y **tres puertas** (dos desde su calle y una desde la calle principal): cuatro por piso. Al entrar al rectángulo de una mesa te sumas a su conversación (voz, cámara y pantalla compartida) y solo escuchas y ves a quienes están adentro;
    - al lado de cada sala de equipos, a pocos pasos, una **sala de charla**: cuatro por piso, lejos entre sí. Cada una es un edificio grande del color de la sala, con borde de luz y su nombre en el techo, y tiene una alfombra de su color frente a la puerta;
    - el suelo es blanco, con un **camino apenas teñido del color de cada sala de charla** (y del auditorio) que va desde la puerta principal (o el ascensor, arriba) hasta su puerta;
    - cada sala de equipos lleva su nombre («SALA DE EQUIPOS 1», «2»…) en sus puertas y un cartel junto a la entrada desde la calle principal;
    - los **stands** van pegados a la pared de arriba de las calles cruzadas;
    - **el patio de afuera** rodea el edificio por los costados y por abajo, todo abierto y conectado. Al oeste hay un **parque** (árboles, fuente, bancos, ajedrez) y un **patio** con sombrillas; al este, un **café** y una **zona de descanso** (sillones, puffs, ping-pong y metegol); abajo, la **plaza de llegada**. Arriba, el mismo contorno es una terraza con jardín, food court, zona tranquila y arcade. Se entra y se sale por muchos lados: las puntas de las dos calles cruzadas, la puerta principal y la puerta de atrás de las salas de equipos 3 y 4;
    - **la llegada**: desde recepción apareces en la plaza, con árboles, fuentes y bancos, y un camino de piedra lleva a una antesala con columnas de luz, tótems de patrocinadores y el photobooth, hasta la puerta principal con el cartel «HACK NIGHT LATAM · BIENVENIDOS»;
    - **planta baja**: el **auditorio principal** al final de la calle, con los cuartos de **mentores** y de **staff** a los lados (con puerta y su nombre; adentro, una mesa con café para charlar) y el ascensor;
    - **piso de arriba**: las salas de equipos 5 a 8, una terraza, una sala de descanso y una zona de juegos.
    - Al crear el hackathon se elige el cupo (100 a 500) y se abren 2, 4, 5, 7 u 8 salas de equipos; las demás quedan cerradas, con un cartel que dice con cuántos participantes se abren. Un hackathon tiene el auditorio y hasta 8 salas de charla (4 por piso). También se cargan los correos de **organizadores** (⭐) y **mentores** (🧭).
  - El piso de arriba de todas las temáticas es un gran pasillo con la escalera al medio: las salas dan a ese pasillo y hay cuatro stands.
  - En todos, la entrada del auditorio es monumental (columnas, puertas dobles y marquesina con luces).
  - Las salas van **de a dos** y en distintas zonas (2 · 2 · 2 · 2 + el auditorio). Algunas tienen la puerta de frente y otras en un muro lateral. Cada sala es un edificio con su nombre en el techo.
  - Ninguna sala queda escondida: todas dan al lobby, al bulevar o al pasillo del auditorio, y se ven apenas llegas. Cafetería, juegos y patios quedan a un costado, detrás de portales.
  - Entre una zona y otra hay **portales con el nombre de la zona** o carteles con flecha («← CAFETERÍA», «JUEGOS →»).
  - Las paredes tienen un color bien distinto al piso, y el piso es liso, sin dibujos.
  - Las **escaleras** están en la pared, como una puerta, y no ocupan lugar en el piso: un ascensor en las temáticas modernas y una escalera bajo un arco en las clásicas. Siempre quedan separadas de salas y stands.
  - Las salas de charla se reconocen enseguida: su puerta y su techo llevan 🎤, y por dentro tienen escenario, pantalla y filas de asientos (aula, teatro en abanico, anfiteatro en U o sala ancha).
- **Stands**: todos los eventos tienen: uno por patrocinador y uno del organizador (con la agenda). Son sólidos (se los rodea, no se los cruza) y los atienden **dos personas**: dos muñecos por defecto, o quienes el patrocinador anote con su correo, que pueden pararse detrás del mostrador. Justo frente a cada stand hay un pequeño cuadrado: parado ahí escuchas lo que hablan. Al hablarle a un muñeco (X o clic) cuenta lo que hace la marca y ofrece ir a su sitio.
- **Voz en los pasillos, como en un evento real**: apenas entras al evento escuchas a quienes están cerca: al máximo pegados, cada vez más bajo al alejarse y lo mínimo a 5 cuadros (más lejos ya no se escucha); las paredes cortan el sonido. Así uno se suma a una conversación con solo acercarse. El micrófono empieza **cerrado**: «🔇 Abrir micrófono» (o la tecla **M**, en cualquier conversación) lo abre y lo cierra. En el panel, quien está hablando lleva un anillo verde y «hablando». «🔕 No escuchar a nadie» corta todo (no escuchas ni te escuchan) y «🔊 Volver a escuchar» lo reactiva. Cada persona conecta con las 10 más cercanas. En la recepción no hay voz: solo sirve para entrar a los eventos.
- **Charla privada por micrófono**: con «🔒 Charla privada» (o haciendo clic en una persona, o en 🎙 en la lista «En el evento») invitas a alguien. Si acepta, solo ustedes se escuchan y el resto del evento queda en silencio, incluido el ponente si estás en una sala. Con «＋ Añadir» se suman más personas (hasta 8). En la charla puedes prender la cámara y compartir tu pantalla. Para una charla privada **tienen que estar uno al lado del otro**: se invita (o se pide sumarse) a 3 cuadros o menos, y quien se aleja a más de 4 de los demás sale de la charla. Quienes están en la misma charla privada quedan dentro de una **burbuja violeta en el piso** y llevan 🔒 sobre su nombre; cualquiera puede hacer clic en esa persona y **pedir sumarse** («✋ Pedir sumarme»): quienes están adentro ven el pedido y lo aceptan o no.
- **Seguir a alguien**: haciendo clic en una persona, «👣 Seguir» te lleva a su lado y te mantiene ahí mientras camina. Se deja de seguir al caminar por tu cuenta, con «Dejar de seguir» o si esa persona entra a una sala.
- **El panel de la derecha se esconde** con la pestaña azul de su borde («Ocultar panel» / «Mostrar panel»). En el pasillo flota sobre el mapa y se desliza: el mapa no cambia de tamaño y solo se corre la cámara. Dentro de las salas se achica su columna. El navegador lo recuerda.
- Las **invitaciones a una charla privada** aparecen en el medio de la pantalla.
- **Sin choques**: solo las paredes cortan el paso. Muebles y personas se pueden atravesar, aunque los caminos automáticos rodean los muebles.
- **Cámara**: tu personaje siempre queda al centro de la pantalla; solo se mueve del centro al llegar a los bordes del recinto.
- **Puertas**: cada una muestra el nombre de la sala, la charla en curso o la próxima, y su horario (por ejemplo «10:00–10:45»).
- **Directorio**: los tótems con **?** (y el botón «Cómo llegar a cada sala») muestran dónde está cada sala y qué charla hay ahora y después. Se puede **marcar el camino en el suelo** o pedir **«Llevarme»** para ir caminando solo.
- **Minimapa** arriba a la derecha, con tu posición y las puertas.
- **Sala**: al entrar, tu personaje camina hasta un asiento libre y se sienta. Después aparece la pantalla del ponente, y abajo se ve el público con globos de chat y reacciones. El auditorio principal es más grande, con escenario amplio y pantallas de patrocinadores enormes.
- **Moverse e interactuar**: flechas o WASD, o clic en el piso. Tu personaje lleva un anillo naranja a los pies, para encontrarlo entre la gente. Arrastrando el mapa (con el mouse o el dedo) se mira alrededor sin mover al personaje; al volver a caminar, la cámara lo sigue de nuevo. X para hablar o usar un directorio, y teclas 1 a 5 para reaccionar (👋 👏 ❤️ 😂 🎉).
- **Ponente**: dentro de su sala usa «¿Eres el ponente?» con su código y su personaje pasa al atril. Desde ahí puede:
  - transmitir su **voz**, su **pantalla** o su **cámara** en vivo (WebRTC);
  - subir un **PDF** y pasar las diapositivas;
  - pegar un enlace de **YouTube Live o Vimeo**.

## Eventos de ejemplo

| Número | Evento | Temática | Acceso |
| --- | --- | --- | --- |
| 101 | MyConferences Tech Summit (auditorio + 10 salas, en dos pisos) | Tecnológica | Abierto |
| 202 | Stellar Builders Day (auditorio + 8 salas) | Medieval | Privado |
| 303 | Demo Day · Inversores (auditorio + 8 salas) | Minimalista | Privado |
| 404 | Stellar Hub LatAm (auditorio + 8 salas, 10 patrocinadores en la expo, entre ellos Stellar) | Stellar | Abierto |
| 505 | Hack Night LatAm (auditorio + 8 salas, 8 patrocinadores, cupo de 200: dos salas de equipos con 56 mesas) | Hackathon | Abierto |
| 606 | Starmaker Stellar LATAM (oficinas: la Sala Stellar con 8 salas chiquitas al azar, cowork, estudio, karaoke, juegos, mentores y BAF; patrocinan Stellar y The BAF Network) | Starmaker | Abierto |

Se definen en `server/src/seed.ts`. Sus patrocinadores son marcas ficticias con logos de ejemplo en `server/assets/logos`. La gente que conversa en los pasillos es decorativa: da ambiente y no son personas conectadas.

## Cómo correrlo

Requiere Node 20 o superior.

```bash
npm install
npm run dev
```

Abre http://localhost:5173. Al arrancar, el servidor muestra en la terminal las salas, cuántos invitados tiene cada una privada y el **código de ponente** de cada sala.

Para probar con varias personas, abre la app en otra ventana o en modo incógnito. Sin `SMTP_URL`, el código para confirmar cada cuenta nueva se muestra en la terminal del servidor (`[correo] Código para ana@ejemplo.com: 123456`).

Para administrar, agrega tu correo a `server/data/admins.txt` (uno por línea) o arranca con `ADMIN_EMAILS=tu@correo.com npm run dev`.

### Listas de invitados de los eventos de ejemplo

Los eventos que crean las empresas manejan su lista desde el panel. Para los de ejemplo hay dos formas de cargarla y se pueden usar juntas:

- Un archivo `server/data/whitelists.json`:

  ```json
  { "202": ["ana@ejemplo.com", "luis@ejemplo.com"], "303": ["inversora@ejemplo.com"] }
  ```

- La variable `VENUE_WHITELISTS`:

  ```bash
  VENUE_WHITELISTS="202:ana@ejemplo.com|luis@ejemplo.com;303:inversora@ejemplo.com" npm run dev
  ```

Las listas se leen al arrancar el servidor.

### Producción

```bash
npm run build   # compila el cliente en client/dist
npm start       # el servidor sirve la app y el tiempo real en el puerto 3001
npm run check:maps   # revisa los planos de todas las temáticas (puertas, escaleras, zonas, techos y stands)
```

Variables de entorno:

| Variable | Para qué sirve |
| --- | --- |
| `PORT` | Puerto del servidor (por defecto `3001`). |
| `EVENT_NAME` | Nombre del evento de ejemplo 101. |
| `VENUE_WHITELISTS` | Correos invitados a los eventos de ejemplo privados (ver arriba). |
| `SPEAKER_CODES` | Códigos fijos de ponente, por ejemplo `101/stellar:ABC123,202/soroban:XYZ789`. Las salas sin código fijo reciben uno aleatorio al arrancar. |
| `ADMIN_EMAILS` | Correos de administración, separados por coma (además de los de `server/data/admins.txt`). Pueden habilitar a quién crea eventos. |
| `SMTP_URL` | Servidor de correo para mandar los códigos de confirmación, por ejemplo `smtps://usuario:clave@smtp.ejemplo.com:465`. Sin él, los códigos se muestran en la terminal. |
| `MAIL_FROM` | Remitente de esos correos (por defecto `MyConferences <no-reply@myconferences.app>`). |
| `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` | Servidor TURN para que la voz y el video conecten en redes muy cerradas (empresas, universidades), por ejemplo `turn:turn.ejemplo.com:3478`. Sin él se usan solo STUN públicos. |
| `ICE_SERVERS` | En lugar de lo anterior, la lista completa de servidores en JSON (formato `RTCIceServer`). |
| `STELLAR_RECEIVER` | Cuenta de Stellar (empieza con G) que recibe los pagos en USDC de la tienda. Necesita una línea de confianza (trustline) para USDC. |
| `STELLAR_NETWORK` | `testnet` (por defecto) o `public` para cobrar de verdad. |
| `USDC_ISSUER` | Emisor de USDC si no es el de Circle para esa red. |
| `TRUST_PROXY` | Si el servidor está detrás de un proxy (Nginx, Caddy, Render, Railway…), ponlo en `1` para que los límites de intentos usen la IP real de cada persona. |
| `SESSION_SECRET` | Clave para firmar las sesiones. Si no se define, se genera una y se guarda en `server/data/accounts.json`. |
| `DATA_DIR` | Carpeta de las cuentas, los eventos de las empresas y las listas de invitados (por defecto `server/data`). |

Se puede desplegar en cualquier servicio que soporte WebSockets, como Render, Railway o Fly.io. Las carpetas `server/data` (cuentas y eventos) y `server/uploads` (logos y PDF) tienen que estar en un disco persistente.

## Estructura

```
shared/types.ts      Tipos y eventos de Socket.IO compartidos
shared/maps.ts       Mapas: recepción, recinto del evento, salas y auditorio (los usan cliente y servidor)
shared/themes.ts     Temáticas de evento, colores de sala y reacciones
server/src/events.ts Eventos creados por las empresas (archivo JSON)
shared/look.ts       Paletas del personaje y validación
server/src/seed.ts   Eventos de ejemplo: salas, agenda, patrocinadores y listas de invitados
server/src/accounts.ts  Cuentas (archivo JSON, contraseñas con scrypt, sesiones firmadas)
server/src/index.ts  Servidor Express + Socket.IO y API del panel de empresa
client/src/world.ts  Dibujo por temática (pisos, muros, puertas, marquesina, muebles, pantallas) y búsqueda de caminos
client/src/avatar.ts Personaje de bloques visto desde arriba
client/src/Scene.tsx Mapa interactivo: caminar, sentarse, directorios, camino guiado, minimapa, globos y reacciones
client/src/live.ts   Transmisión en vivo del ponente por WebRTC
client/src/          Reception, Hall, RoomView, CompanyPanel, AvatarEditor, AuthDialog, Agenda
```

## Limitaciones actuales

- El audio y el video van directo entre los navegadores (sin servidor de medios), así que hoy funciona bien hasta unas 50 personas por evento. Los topes de 100 y 200 de Comunidad y Pro necesitan un servidor de medios (por ejemplo LiveKit). Compartir pantalla en la tarima con muchas personas mirando exige mucho a la computadora de quien presenta. Para cientos habría que pasar por un servidor de medios (SFU), por ejemplo LiveKit.
- Sin `TURN_URL` solo se usan servidores STUN públicos: en redes corporativas muy cerradas la voz puede no conectar. Un TURN propio (por ejemplo coturn) lo resuelve.
- El chat, las preguntas y las diapositivas viven en memoria: se pierden si el servidor se reinicia. Las cuentas sí se guardan.
- La wallet integrada cobra planes de 30 días en Stellar Testnet. Las renovaciones se confirman manualmente. Bajar de plan no cierra los eventos que ya existen.
- Cada evento tiene el auditorio y entre 8 y 16 salas. En el piso de arriba, los puestos sin sala muestran un cuadro en el muro.
- La agenda se genera alrededor de la hora en que arranca el servidor, para que siempre haya algo en vivo durante la demo.
