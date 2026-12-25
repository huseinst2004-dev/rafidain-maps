# RafidainMaps (خرائط الرافدين)

An Arabic map viewer. A small local Python server reads CADRG/CIB map files and serves them as 256 px tiles to a browser interface.

## Run

```
pip install numpy rasterio pillow
python build_index.py "<path to your maps folder>"
python server.py
```

Then open http://127.0.0.1:8860 (change the port with the `RAFIDAIN_PORT` environment variable). The server listens on localhost only.

## Notes

- `build_index.py` scans the maps folder and writes `index.json`, which lists each layer, its sources and bounds.
- The map files themselves are **not** included in this repository, and neither are `index.json` or the tile cache. You must supply your own CADRG/CIB data.
- Layers: general, navigation and tactical charts, topographic sheets and CIB imagery.
- On Windows, `start.pyw` launches the server without a console window.
