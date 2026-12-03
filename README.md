# Davutpaşa Mama Haritası

YTÜ Davutpaşa Kampüsü'ndeki kedi, köpek ve kuşlar için mama ve su noktalarını gösteren harita. Ziyaretçiler en yakın noktayı bulup kampüs yollarından yürüyüş tarifi alabilir.

## Yeni nokta eklemek

1. Sitenin adresinin sonuna `#yonetici` ekleyip açın. Ya da sol paneldeki **Yönetici** bölümünden **Yönetici modu**na basın.
2. **＋ Nokta ekle**'ye basın ve haritada mama kabının olduğu yere tıklayın. Noktaları sürükleyerek taşıyabilir, düzenleyebilir ya da silebilirsiniz.
3. Değişiklikler önce yalnızca sizin tarayıcınızda taslak olarak durur. Herkes görsün diye:
   - **JSON'u kopyala**'ya basın.
   - GitHub'da `points.json` dosyasını açıp kalem simgesiyle düzenleyin.
   - İçeriği yapıştırıp kaydedin (Commit changes).
4. Site yaklaşık bir dakika içinde güncellenir.

## Dosyalar

- `points.json`: yayındaki mama noktaları.
- `campus.js`: OpenStreetMap'ten alınan kampüs binaları, yollar ve yeşil alanlar.
- `harita/`, `karsilastirma/`: indirilen OSM ve uydu görüntüleri, ayrıca karşılaştırma görseli.
- `scripts/`: verileri indirip hazırlayan Python betikleri (`to_geojson.py`, `compare.py`, `mosaic.py`).

## Kaynaklar

- Harita verisi © [OpenStreetMap](https://www.openstreetmap.org/copyright) katkıcıları (ODbL).
- Uydu görüntüsü © Esri, Maxar, Earthstar Geographics.
- Harita kütüphanesi: [Leaflet](https://leafletjs.com).
