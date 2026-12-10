"""A fresh, authenticated PostgreSQL cluster accessible only on loopback."""
from contextlib import contextmanager
import os
from pathlib import Path
import secrets
import socket
import subprocess
import tempfile

pg = Path(os.environ['PG_BIN']) if os.environ.get('PG_BIN') else Path(subprocess.check_output(['pg_config','--bindir'],text=True).strip())

@contextmanager
def disposable_cluster():
  with tempfile.TemporaryDirectory(prefix='sendipides-race-') as tmp:
    directory = Path(tmp)
    data = directory / 'db'
    password = secrets.token_urlsafe(32)
    password_file = directory / 'password'
    password_file.write_text(password,encoding='ascii')
    with socket.socket() as reservation:
        reservation.bind(('127.0.0.1', 0))
        port = reservation.getsockname()[1]
    env = {**os.environ, 'PGHOST':'127.0.0.1','PGPORT':str(port),'PGUSER':'postgres','PGPASSWORD':password,'PGDATABASE':'postgres', 'PGCONNECT_TIMEOUT':'4'}
    def run(name, *args, sql=None):
        command = [pg / name, *args]
        if name == 'pg_ctl':
            # On Windows the server inherits open pipes and keeps communicate() waiting.
            subprocess.run(command, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL, timeout=60, check=True)
            return ''
        result = subprocess.run(command, input=sql, env=env, text=True, encoding='utf-8', errors='replace', capture_output=True, timeout=1800)
        if result.returncode:
            raise RuntimeError(name+' failed: '+result.stderr[-2000:])
        return result.stdout.strip()
    def query(sql):
        return run('psql','-X','-qAt','-v','ON_ERROR_STOP=1',sql=sql)
    run('initdb','-D',data,'-U','postgres','--pwfile',password_file,'-A','scram-sha-256','--no-sync','--encoding=UTF8','--locale=C')
    password_file.unlink()
    # All clients use loopback TCP. A hosted runner cannot write PostgreSQL's system socket directory.
    with (data / 'postgresql.auto.conf').open('a', encoding='utf-8') as config:
        config.write("\nunix_socket_directories = ''\n")
    server_log = directory / 'server.log'
    try:
        run('pg_ctl','-D',data,'-l',server_log,'-o',f'-h 127.0.0.1 -p {port}','-w','start')
    except subprocess.CalledProcessError as error:
        detail = server_log.read_text(encoding='utf-8', errors='replace') if server_log.exists() else ''
        raise RuntimeError('PostgreSQL startup failed: ' + detail[-2000:]) from error
    try:
        query('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE ROLE authenticator;')
        yield directory, run, query
    finally:
        run('pg_ctl','-D',data,'-m','fast','-w','stop')
