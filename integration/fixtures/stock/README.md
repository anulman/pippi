# Stock plugins for the managed upgrade check

`e36f8151.tar.gz` contains only the files that `tools/check-managed-plugins.sh` previously read from Git. The check pins the SHA-256 of the uncompressed tar before extraction. The digest covers file paths, types and contents without depending on the gzip implementation.

To regenerate the fixture, run this command at the repository root in a clone with the source commit. Python 3.7 or later preserves the entry order. `TarInfo` defaults give each regular file mode `0644` and zero owner IDs and timestamps.

```sh
python3 - <<'PY'
import gzip, hashlib, io, subprocess, tarfile

rev = 'e36f81516bb4aa6abbb31a80aa63fc73b99ea43c'
roots = 'README.md package.json plugin.json plugin.ts persona.ts server.ts'
files = {
    'plugins/pippi': 'access.ts chat-access.ts chat-server.ts chat.module.css chat.ts plugin.json package.json launch.ts plugin.ts server.ts web.tsx worker.ts',
    'examples/pip': roots,
    'examples/pop': roots,
    'examples/meal-plan': 'README.md plugin.json package.json plugin.ts chat-access.ts contract.ts worker.ts server.ts web.tsx style.css',
    'examples/engineering': 'README.md package.json plugin.json plugin.ts style.css tsconfig.json web.tsx',
}
stream = io.BytesIO()
with tarfile.open(fileobj=stream, mode='w', format=tarfile.USTAR_FORMAT) as archive:
    for folder, names in files.items():
        for name in names.split():
            entry = tarfile.TarInfo(f'{folder}/{name}')
            data = subprocess.check_output(['git', 'show', f'{rev}:{entry.name}'])
            entry.size = len(data)
            archive.addfile(entry, io.BytesIO(data))
raw = stream.getvalue()
with gzip.GzipFile('integration/fixtures/stock/e36f8151.tar.gz', 'wb', compresslevel=9, mtime=0) as out:
    out.write(raw)
print(hashlib.sha256(raw).hexdigest())
PY
```
