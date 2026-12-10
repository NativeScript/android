package android.view;

public abstract class ViewGroup extends View {
    protected abstract void onLayout(boolean changed, int left, int top, int right, int bottom);
}
