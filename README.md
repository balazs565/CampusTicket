# CampusTicket

Egyetemi hibajegykezelő bemutatóalkalmazás. A felületen rögzíthető a hiba és a helyszíne, megtekinthető a legutóbbi 100 hibajegy, illetve lezárható vagy újranyitható egy bejegyzés. A fejlécben az utolsó kérésre válaszoló API-konténer neve látható.

## Architektúra

```mermaid
flowchart LR
    Browser["Böngésző"] --> Tunnel["Cloudflare Quick Tunnel"]
    Tunnel -->|8080| Web["web · Nginx és webes felület"]
    Browser -. helyi 8080 .-> Web
    Web -->|edge overlay · api:8000| Api["api · Flask és Gunicorn · 2 replika"]
    Api -->|data overlay · db:5432| Db["db · PostgreSQL · 1 replika"]
    Db --- Volume[("pgdata volume")]
```

Az Nginx a `/api/` kéréseket az `api` szolgáltatásnak továbbítja. Az API a belső `data` hálózaton éri el a `db` szolgáltatást. A Swarm a 8080-as hostportot a `web` szolgáltatáshoz irányítja. Az API és az adatbázis portja a Docker-hálózatokon érhető el. A web és az API saját Dockerfile-ból készül.

## Helyi fejlesztés Docker Compose-zal

Szükséges a Docker Engine vagy Docker Desktop és a Docker Compose. A parancsokat a repository gyökérmappájából futtasd. Az alábbi lépés egyszer hoz létre egy helyi jelszót. A Compose az alkalmazás nem root folyamata számára is olvasható fájlt csatol be. A fájlhoz a gazdagépen a védett könyvtár korlátozza a hozzáférést.

```sh
mkdir -p .secrets
chmod 700 .secrets
test -f .secrets/db_password || openssl rand -hex 32 > .secrets/db_password
chmod 644 .secrets/db_password

docker compose up --build -d --wait
docker compose ps
```

Nyisd meg a [helyi alkalmazást](http://localhost:8080). Vegyél fel egy próbahibajegyet, frissítsd az oldalt, és zárd le a jegyet. A `docker compose down` felszabadítja a 8080-as portot a Swarm számára. A Compose és a Swarm külön adatbázis-volume-ot használ.

## Telepítés egynode-os Docker Swarmra

### Image-ek elkészítése és feltöltése

A helyi bemutatóhoz a node-on futó, loopbackre kötött registry használható. A registry konténert egyszer hozd létre. Ha a következő próbán áll, a `docker start campusticket-registry` paranccsal indítsd újra.

```sh
docker run -d --name campusticket-registry -p 127.0.0.1:5007:5000 registry:3.0.0
export IMAGE_PREFIX=localhost:5007/campusticket
export IMAGE_TAG=1.0.0
docker compose build web api
docker compose push web api
```

Docker Hub használatához hozd létre a `campusticket-web` és a `campusticket-api` repókat, futtasd a `docker login` parancsot, és az image-ek építése előtt állítsd az `IMAGE_PREFIX` értékét `sajatfelhasznalo/campusticket`-re. Privát image-ek telepítésekor add meg a deploy parancsnak a `--with-registry-auth` kapcsolót. Építéskor az image architektúrája egyezzen a futtató node-éval.

### Manager és a stack indítása

A `docker swarm init` egyszer szükséges a Swarm létrehozásához. Az adatbázist címkével a helyi volume-ot birtokló node-hoz kötjük. A secretet egyszer hozd létre a fenti jelszófájlból. Ha új shellt nyitsz, exportáld újra az image-változókat, ha eltérnek a `stack.yml` helyi alapértékeitől.

```sh
docker swarm init >/dev/null
docker node ls
docker node update --label-add campusticket_db=true "$(docker info --format '{{.Swarm.NodeID}}')"
docker secret create campusticket_db_password .secrets/db_password
docker stack config -c stack.yml
docker stack deploy -c stack.yml campus
docker stack services campus
docker stack ps campus
```

Az első telepítés után várd meg, amíg az API `2/2`, a web és a DB `1/1` állapotot mutat. A `docker stack deploy` a registryben lévő image-ekből indít szolgáltatásokat. A `db/init.sql` üres adatbázis-volume első indításakor fut le. Az API saját healthcheckje a HTTP-folyamatot ellenőrzi, a PostgreSQL-é a helyi TCP-elérést.

## Élő tesztek

1. **Rögzítés és visszaolvasás.** A Swarm futása közben hozz létre a webes felületen egy „Nem működik a projektor” hibajegyet „BC.201” helyszínnel. Frissítsd az oldalt, ellenőrizd az azonosítóját, majd zárd le.
2. **Skálázás.** Futtasd a `docker service scale campus_api=3` parancsot. A `docker stack services campus` kimenetén várd meg az API `3/3` állapotát. A `docker service ps campus_api` három futó taskot mutat. A böngészőben a Frissítés gombbal kérhetsz új választ az API-tól.
3. **Automatikus helyreállás.** A `docker ps --filter label=com.docker.swarm.service.name=campus_api` kimenetéből válassz egy futó konténerazonosítót és futtasd rá a `docker stop` parancsot. A `docker service ps campus_api` kimenetén ellenőrizd a régi taskot és a helyén futó újat. A stack szolgáltatáslistájában újra `3/3` jelenik meg.
4. **Perzisztencia.** Futtasd a `docker service update --force campus_db` parancsot. A `docker service ps campus_db` kimenete igazolja, hogy új task indult ugyanazon a node-on. Amint a DB újra elérhető, frissítsd a hibajegylistát. Ugyanannak a jegynek ugyanazzal az állapottal kell megjelennie.
5. **Internetes elérés.** Telepített `cloudflared` esetén nyiss külön terminált, és futtasd az alábbi parancsot. A terminálban kapott HTTPS-címet nyisd meg másik hálózatról, például mobilnetről. Ellenőrizd, hogy látszik-e a létrehozott próbahibajegy. A beadásba az éppen működő címet írd be.

```sh
cloudflared tunnel --url http://localhost:8080
```

Docker Desktopon telepített `cloudflared` helyett a hivatalos image is futtatható. A konténer a `host.docker.internal` néven éri el a gép 8080-as portját. Ha az új címet a böngésző még nem találja, várj egy keveset a DNS-feloldásra, majd próbáld újra.

```sh
docker run --rm --name campusticket-tunnel cloudflare/cloudflared:2026.12.0 \
  tunnel --no-autoupdate --protocol http2 --url http://host.docker.internal:8080
```

**Nyilvános demó:** [CampusTicket megnyitása](https://sale-reply-footwear-pure.trycloudflare.com/). A cím ideiglenes, és a Docker Desktop, a Swarm és a Quick Tunnel futása alatt érhető el. A tunnel újraindítása új címet ad.

A háttérben futó tunnelt a bemutató után a `docker stop campusticket-tunnel` paranccsal állíthatod le. Előtérben futtatva használd a `Ctrl+C` billentyűkombinációt.

Az első futtatás eredményei és képernyőképe a [projektdokumentációban](output/pdf/CampusTicket-dokumentacio.pdf) szerepelnek.

## Védés és korlátok

- **Image, konténer, service és task.** Az image-ből indul a konténer. A service rögzíti a kívánt állapotot. Egy task a service ütemezett példánya. A Swarm egy új taskkal pótolja a leállított példányt.
- **Két API és egy PostgreSQL.** Az API-példányok közös PostgreSQL-adatbázist használnak. A helyi volume a hozzárendelt node-on őrzi az adatokat. Egyetlen node-dal a bemutató konténerszintű helyreállást igazol.
- **Titkok.** A DB-jelszó a helyi `.secrets/` mappában és a Swarm secretben van. A repositoryba csak a konfiguráció kerül. A nyilvános demó hitelesítés nélküli és írható, ezért kizárólag kitalált tesztadatokat használj.
- **Leállítás.** A `docker stack rm campus` leállítja a stack szolgáltatásait. A helyi adatbázis-volume külön erőforrás, így a következő telepítéskor tovább használható.

Dokumentáció: [Docker stack telepítés](https://docs.docker.com/engine/swarm/stack-deploy/), [Docker secrets](https://docs.docker.com/engine/swarm/secrets/), [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).
