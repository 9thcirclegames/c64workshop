// Compatibility adapter for the original example's older sprite API.
#include "sprites.h"
#define sprite_shape(index, data) sprite_set_shapes(data, index, 1)
#include "joygame.c"
