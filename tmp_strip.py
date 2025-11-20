from pathlib import Path
path = Path('src/tournaments/RoundRobinScheduleView.ts')
text = path.read_text(encoding='utf-8')
keyword = '  private renderMatchContent('
first = text.find(keyword)
second = text.find(keyword, first + len(keyword))
if second == -1:
    raise SystemExit('only one occurrence found')
start = second
end = text.find('  private renderPlayerColumn', start)
if end == -1:
    raise SystemExit('renderPlayerColumn not found after second renderMatchContent')
text = text[:start] + text[end:]
path.write_text(text, encoding='utf-8')
