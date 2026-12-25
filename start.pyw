"""مشغّل خرائط الرافدين: يشغّل الخادم (إن لم يكن يعمل) ويفتح البرنامج في نافذة مستقلة."""
import os, subprocess, threading, time, urllib.request

PORT = 8860
URL = f'http://127.0.0.1:{PORT}/'
HERE = os.path.dirname(os.path.abspath(__file__))

def running():
    try:
        return urllib.request.urlopen(URL + 'api/ping', timeout=1).read() == b'rafidain'
    except Exception:
        return False

def open_window():
    for edge in (r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
                 r'C:\Program Files\Microsoft\Edge\Application\msedge.exe'):
        if os.path.exists(edge):
            subprocess.Popen([edge, f'--app={URL}', '--start-maximized'])
            return
    os.startfile(URL)

if running():
    open_window()
else:
    os.chdir(HERE)
    import server
    t = threading.Thread(target=server.serve, daemon=True)
    t.start()
    for _ in range(50):
        if running():
            break
        time.sleep(0.1)
    open_window()
    t.join()
