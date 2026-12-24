import { memoryLinkPair } from '@earendil-works/chord';

export function attachPage(reader, pipe) {
  const [client, host] = memoryLinkPair();
  let buffered = '';
  const stop = () => { client.close(); pipe.destroy(); };
  pipe.on('error', stop);
  pipe.on('close', stop);
  pipe.on('end', stop);
  pipe.setEncoding('ascii');
  pipe.on('data', chunk => {
    buffered += chunk;
    let end;
    while ((end = buffered.indexOf('\n')) >= 0) {
      if (end > 1400000) return stop();
      const data = Buffer.from(buffered.slice(0, end), 'base64');
      if (data.length > 1048576 || data.toString('base64') !== buffered.slice(0, end)) return stop();
      buffered = buffered.slice(end + 1);
      client.send(Uint8Array.from(data));
    }
    if (buffered.length > 1400000) stop();
  });
  client.onClose(() => pipe.destroy());
  client.onMessage(bytes => {
    if (pipe.destroyed || bytes.length > 1048576 || pipe.writableLength > 8388608) return stop();
    pipe.write(Buffer.from(bytes).toString('base64') + '\n');
  });
  reader.accept(host);
  return stop;
}
