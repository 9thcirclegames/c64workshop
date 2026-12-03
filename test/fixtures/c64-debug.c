volatile unsigned char *screen = (unsigned char *)0x0400;

void draw_char(void) {
  screen[0]++;
}

void draw_string(void) {
  draw_char();
  screen[1]++;
  draw_char();
  screen[2]++;
}

void main(void) {
  while (1) draw_string();
}
