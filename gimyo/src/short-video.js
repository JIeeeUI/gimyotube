function isShortVideo(video) {
  const duration=video.durationSec ?? video.duration_sec;
  return (Number.isFinite(duration) && duration<180) || /#shorts|쇼츠/i.test(String(video.title??''));
}
module.exports={isShortVideo};
