# 0002 – Provinser från Natural Earth admin 1

Spelaren ska kunna erövra delar av länder. Natural Earth 1:10m admin 1 (public domain) ger ~4 600 enheter; för
många små enheter slås ihop per region eller med k-medel, och geometrin förenklas till ~1,7 MB (≈370 kB gzip).
Inget nytt npm-beroende: byggskriptet använder befintliga topojson-paket. Källfilerna hämtas till `data-src/`
(ingår inte i repot) och resultatet checkas in.
