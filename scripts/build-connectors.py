"""Lint and package the exact committed connector sources; --check verifies ZIP parity."""
import os, pathlib, subprocess, sys, zipfile, xml.etree.ElementTree as ET
root = pathlib.Path(__file__).resolve().parents[1]
php = os.environ.get('PHP_BIN', 'php')
packages = [
    ('connectors/prestashop/allsellio-prestashop-connector', 'allsellioconnector', 'connectors/prestashop/allsellioconnector-1.1.6.zip'),
    ('connectors/woocommerce/sellio-connector-wp-plugin', 'sellio-connector', 'connectors/woocommerce/sellio-connector-1.1.0.zip'),
    ('connectors/subiekt-gt', '', 'public/connectors/subiekt-gt.zip'),
]
if '--subiekt-only' in sys.argv:
    packages = [packages[-1]]
for source, prefix, destination in packages:
    source_dir = root / source
    if not source_dir.is_dir():
        raise RuntimeError(f'Connector source directory is missing: {source_dir}. Keep connector sources in the repository alongside the ZIP.')
    files = sorted(p for p in source_dir.rglob('*') if p.is_file())
    if not files:
        raise RuntimeError(f'Connector source directory is empty: {source_dir}')
    expected = {}
    for path in files:
        if path.suffix == '.php':
            subprocess.run([php, '-l', str(path)], check=True, capture_output=True)
        if path.suffix == '.xml': ET.parse(path)
        content = path.read_bytes().replace(b'\r\n', b'\n')
        if any(marker in content for marker in (b'<<<<<<<', b'>>>>>>>')):
            raise RuntimeError(f'Merge conflict: {path}')
        relative = path.relative_to(root / source).as_posix()
        expected[f'{prefix}/{relative}' if prefix else relative] = content
    target = root / destination
    if '--check' in sys.argv:
        with zipfile.ZipFile(target) as archive:
            actual = {name: archive.read(name) for name in archive.namelist() if not name.endswith('/')}
        assert actual == expected, f'ZIP differs from source: {target}'
    else:
        with zipfile.ZipFile(target, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
            for name, content in expected.items():
                info = zipfile.ZipInfo(name, (2026, 12, 20, 0, 0, 0))
                info.compress_type = zipfile.ZIP_DEFLATED
                archive.writestr(info, content)
    print(f'Connector source and ZIP parity: {destination}')
