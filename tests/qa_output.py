"""Own and clean the output directory created by one QA run."""
import os
import stat
import tempfile
from pathlib import Path


def _clear_directory(fd, path, flags):
    for name in os.listdir(fd):
        before = os.stat(name, dir_fd=fd, follow_symlinks=False)
        if stat.S_ISDIR(before.st_mode):
            child_fd = os.open(name, flags, dir_fd=fd)
            try:
                if not os.path.samestat(before, os.fstat(child_fd)):
                    raise RuntimeError(f'Refusing to clean QA directory {path / name}: identity changed')
                _clear_directory(child_fd, path / name, flags)
            finally:
                os.close(child_fd)
            if not os.path.samestat(before, os.stat(name, dir_fd=fd, follow_symlinks=False)):
                raise RuntimeError(f'Refusing to remove QA directory {path / name}: identity changed')
            os.rmdir(name, dir_fd=fd)
        else:
            os.unlink(name, dir_fd=fd)


class TestOutput:
    def __init__(self, env_name, prefix):
        self.env_name = env_name
        self.prefix = ''.join(char if char.isalnum() or char in '-_' else '-' for char in prefix)
        self.keep = os.environ.get('KEEP_TEST_MEDIA') == '1'
        self.path = None
        self._identity = None
        self._closed = False

    def __enter__(self):
        if self.path is not None or self._closed:
            raise RuntimeError('QA output contexts can only be entered once')
        configured = os.environ.get(self.env_name)
        parent = None
        if configured:
            parent = Path(configured).expanduser()
            parent.mkdir(parents=True, exist_ok=True)
            if parent.is_symlink():
                raise ValueError(f'{self.env_name} must not be a symbolic link: {parent}')
            parent = parent.resolve()
        self.path = Path(tempfile.mkdtemp(
            prefix=f'three-home-{self.prefix}-', dir=str(parent) if parent else None))
        fd = os.open(self.path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            created = os.fstat(fd)
            if os.listdir(fd):
                raise RuntimeError(f'Refusing to own QA run directory {self.path}: directory is not empty')
            self._identity = (created.st_dev, created.st_ino)
            self._check_identity(self.path.lstat())
        except BaseException:
            self._closed = True
            raise
        finally:
            os.close(fd)
        return self

    def cleanup(self):
        if self.path is None or self._closed:
            return
        try:
            current = self.path.lstat()
        except FileNotFoundError:
            self._closed = True
            return
        self._check_identity(current)
        if self.keep:
            print(f'KEEP_TEST_MEDIA {self.path}', flush=True)
            self._closed = True
            return
        flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
        fd = os.open(self.path, flags)
        try:
            self._check_identity(os.fstat(fd))
            _clear_directory(fd, self.path, flags)
            self._check_identity(self.path.lstat())
            os.rmdir(self.path)
        finally:
            os.close(fd)
            self._closed = True

    def _check_identity(self, current):
        identity = (current.st_dev, current.st_ino)
        if identity != self._identity:
            self._closed = True
            raise RuntimeError(
                f'Refusing to clean QA run directory {self.path}: directory identity changed '
                f'(expected device/inode {self._identity}, found {identity})')

    def __exit__(self, exc_type, exc_value, traceback):
        self.cleanup()
        return False
