# Runs a command in a terminal of its own and types into it, each answer only once its question is on
# the screen. Takes one JSON argument: argv, env and steps, a list of [wait for this, then type this].
# Prints what the screen showed and how the command ended.
import json, os, pty, select, signal, sys, time

spec = json.loads(sys.argv[1])
pid, terminal = pty.fork()
if pid == 0:
    os.execve(spec['argv'][0], spec['argv'], spec['env'])

screen = b''
deadline = time.time() + 120


def more():
    global screen
    ready, _, _ = select.select([terminal], [], [], max(0, deadline - time.time()))
    if not ready:
        return False
    try:
        chunk = os.read(terminal, 4096)
    except OSError:
        return False
    screen += chunk
    return bool(chunk)


at = 0
for wait, typed in spec['steps']:
    wanted = wait.encode()
    while wanted not in screen[at:] and more():
        pass
    if wanted not in screen[at:]:
        break
    at = screen.index(wanted, at) + len(wanted)
    # No person is this quick. The bash of macOS can lose a Ctrl+C that arrives in the instant between
    # its question and its read, and then it waits on until another key.
    if typed.startswith('\x03'):
        time.sleep(0.5)
    os.write(terminal, typed.encode())

while more():
    pass
if time.time() >= deadline:
    os.kill(pid, signal.SIGKILL)
_, status = os.waitpid(pid, 0)
print(json.dumps({'screen': screen.decode('utf-8', 'replace'), 'code': os.waitstatus_to_exitcode(status)}))
