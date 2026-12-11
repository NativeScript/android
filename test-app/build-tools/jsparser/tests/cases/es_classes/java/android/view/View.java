package android.view;

public class View {
    public View() {
    }

    public void onDraw(Object canvas) {
    }

    public void onAttachedToWindow() {
    }

    public interface OnClickListener {
        void onClick(View view);
    }

    public interface OnLongClickListener {
        boolean onLongClick(View view);
    }

    public interface OnHoverListener {
        boolean onHover(View view, Object event);
    }
}
